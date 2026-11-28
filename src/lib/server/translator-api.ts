import type { ResumeProfile } from "@/types/resume";
import {
  hasEnglishMarkers,
  hasIndonesianMarkers,
  translateProfileDeterministic
} from "@/lib/ats/translator";

export type NeuralTranslateProvider = "deepl" | "libretranslate" | "mymemory";

type CacheEntry = {
  text: string;
  provider: NeuralTranslateProvider;
  expiresAt: number;
};

const CACHE_TTL_MS = 30 * 60 * 1000;
const MAX_CACHE_SIZE = 2000;
const translationCache = new Map<string, CacheEntry>();

const PROPER_ENTITY_PREFIX_RE = /^(?:pt|cv|yayasan|kementerian|dinas|universitas|institut|politeknik|sma|smk|smp|sd)\b/i;

const readCache = (lang: "id" | "en", text: string): CacheEntry | null => {
  const key = `${lang}:${text}`;
  const hit = translationCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    translationCache.delete(key);
    return null;
  }
  return hit;
};

const writeCache = (lang: "id" | "en", source: string, translated: string, provider: NeuralTranslateProvider) => {
  if (translationCache.size >= MAX_CACHE_SIZE) {
    const firstKey = translationCache.keys().next().value;
    if (firstKey) translationCache.delete(firstKey);
  }
  translationCache.set(`${lang}:${source}`, {
    text: translated,
    provider,
    expiresAt: Date.now() + CACHE_TTL_MS
  });
};

const decodeHtmlEntities = (text: string): string =>
  text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)));

const postCleanTranslatedSegment = (value: string, targetLang: "id" | "en"): string => {
  let clean = decodeHtmlEntities(value).replace(/\s+/g, " ").trim();
  if (targetLang === "en") {
    clean = clean.replace(/\bIPK\b/g, "GPA");
  } else {
    clean = clean.replace(/\bGPA\b/g, "IPK");
  }
  return clean;
};

const isAlreadyInTargetLanguage = (text: string, targetLang: "id" | "en"): boolean => {
  const clean = text.trim();
  if (!clean) return true;
  if (targetLang === "en") {
    return !hasIndonesianMarkers(clean) && hasEnglishMarkers(clean);
  }
  return !hasEnglishMarkers(clean) && hasIndonesianMarkers(clean);
};

const splitLongSegment = (text: string, maxLen = 420): string[] => {
  const clean = text.trim();
  if (clean.length <= maxLen) return [clean];

  const sentences = clean.split(/(?<=[.!?])\s+/);
  const chunks: string[] = [];
  let current = "";

  for (const sentence of sentences) {
    if (!current) {
      current = sentence;
    } else if (current.length + 1 + sentence.length <= maxLen) {
      current = `${current} ${sentence}`;
    } else {
      chunks.push(current);
      current = sentence;
    }
  }
  if (current) chunks.push(current);

  return chunks.flatMap((chunk) => {
    if (chunk.length <= maxLen) return [chunk];
    const parts: string[] = [];
    for (let i = 0; i < chunk.length; i += maxLen) {
      parts.push(chunk.slice(i, i + maxLen));
    }
    return parts;
  });
};

const runWithConcurrency = async <T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> => {
  const results = new Array<R>(items.length);
  let cursor = 0;

  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      results[idx] = await worker(items[idx], idx);
    }
  });

  await Promise.all(runners);
  return results;
};

const translateWithDeepL = async (
  segments: string[],
  targetLang: "id" | "en",
  apiKey: string
): Promise<string[] | null> => {
  const endpoint = apiKey.endsWith(":fx")
    ? "https://api-free.deepl.com/v2/translate"
    : "https://api.deepl.com/v2/translate";

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `DeepL-Auth-Key ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        text: segments,
        target_lang: targetLang === "en" ? "EN-US" : "ID"
      }),
      signal: AbortSignal.timeout(15000)
    });

    if (!response.ok) return null;
    const data = await response.json();
    const translations = Array.isArray(data?.translations) ? data.translations : null;
    if (!translations || translations.length !== segments.length) return null;

    return translations.map((item: { text?: string }, i: number) =>
      typeof item?.text === "string" && item.text.trim()
        ? postCleanTranslatedSegment(item.text, targetLang)
        : segments[i]
    );
  } catch {
    return null;
  }
};

const translateSingleWithLibreTranslate = async (
  text: string,
  targetLang: "id" | "en",
  baseUrl: string,
  apiKey?: string
): Promise<string | null> => {
  const cleanUrl = baseUrl.trim().replace(/\/+$/, "");
  const endpoint = cleanUrl.endsWith("/translate") ? cleanUrl : `${cleanUrl}/translate`;

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        q: text,
        source: "auto",
        target: targetLang,
        format: "text",
        ...(apiKey ? { api_key: apiKey } : {})
      }),
      signal: AbortSignal.timeout(10000)
    });

    if (!response.ok) return null;
    const data = await response.json();
    if (typeof data?.translatedText === "string" && data.translatedText.trim()) {
      return postCleanTranslatedSegment(data.translatedText, targetLang);
    }
    return null;
  } catch {
    return null;
  }
};

const translateSingleWithMyMemory = async (
  text: string,
  targetLang: "id" | "en",
  email?: string
): Promise<string | null> => {
  const langpair = targetLang === "en" ? "id|en" : "en|id";
  const chunks = splitLongSegment(text, 420);
  const translatedChunks: string[] = [];

  for (const chunk of chunks) {
    try {
      const url = new URL("https://api.mymemory.translated.net/get");
      url.searchParams.set("q", chunk);
      url.searchParams.set("langpair", langpair);
      if (email?.trim()) {
        url.searchParams.set("de", email.trim());
      }

      const response = await fetch(url.toString(), {
        method: "GET",
        signal: AbortSignal.timeout(8000)
      });

      if (!response.ok) return null;
      const data = await response.json();

      if (data?.responseStatus === 429 || data?.quotaFinished === true) {
        return null;
      }

      const rawText = typeof data?.responseData?.translatedText === "string"
        ? data.responseData.translatedText.trim()
        : "";

      if (
        !rawText ||
        /MYMEMORY WARNING|QUERY LENGTH LIMIT|INVALID LANGUAGE PAIR/i.test(rawText)
      ) {
        return null;
      }

      translatedChunks.push(postCleanTranslatedSegment(rawText, targetLang));
    } catch {
      return null;
    }
  }

  return translatedChunks.length ? translatedChunks.join(" ") : null;
};

type SlotSetter = {
  source: string;
  apply: (translated: string) => void;
};

/**
 * Menerjemahkan kolom prosais CV lewat API terjemahan neural gratis/berkualitas
 * (DeepL API Free/Pro -> LibreTranslate -> MyMemory Neural MT tanpa key)
 * dengan menjaga struktur, nama entitas legal, istilah teknologi, dan metrik angka.
 */
export const translateResumeWithNeuralApi = async (
  resume: ResumeProfile,
  targetLang: "id" | "en"
): Promise<{ profile: ResumeProfile; provider: NeuralTranslateProvider } | null> => {
  const working: ResumeProfile = structuredClone(translateProfileDeterministic(resume, targetLang));
  const slots: SlotSetter[] = [];

  if (resume.contact?.headline?.trim()) {
    slots.push({
      source: resume.contact.headline.trim(),
      apply: (val) => {
        working.contact.headline = val;
      }
    });
  }

  if (resume.summary?.trim()) {
    slots.push({
      source: resume.summary.trim(),
      apply: (val) => {
        working.summary = val;
      }
    });
  }

  (resume.workExperience ?? []).forEach((src, i) => {
    const target = working.workExperience[i];
    if (!target) return;
    if (src.role?.trim()) {
      slots.push({
        source: src.role.trim(),
        apply: (val) => {
          target.role = val;
        }
      });
    }
    (src.bulletPoints ?? []).forEach((bullet, bIdx) => {
      if (bullet?.trim()) {
        slots.push({
          source: bullet.trim(),
          apply: (val) => {
            target.bulletPoints[bIdx] = val;
          }
        });
      }
    });
  });

  (resume.education ?? []).forEach((src, i) => {
    const target = working.education[i];
    if (!target) return;
    if (src.fieldOfStudy?.trim()) {
      slots.push({
        source: src.fieldOfStudy.trim(),
        apply: (val) => {
          target.fieldOfStudy = val;
        }
      });
    }
    if (src.thesisTitle?.trim()) {
      slots.push({
        source: src.thesisTitle.trim(),
        apply: (val) => {
          target.thesisTitle = val;
        }
      });
    }
    if (src.achievements?.trim()) {
      slots.push({
        source: src.achievements.trim(),
        apply: (val) => {
          target.achievements = val;
        }
      });
    }
    (src.relevantCoursework ?? []).forEach((course, cIdx) => {
      if (course?.trim()) {
        slots.push({
          source: course.trim(),
          apply: (val) => {
            if (!target.relevantCoursework) target.relevantCoursework = [];
            target.relevantCoursework[cIdx] = val;
          }
        });
      }
    });
  });

  (resume.projects ?? []).forEach((src, i) => {
    const target = working.projects[i];
    if (!target) return;
    if (src.name?.trim()) {
      slots.push({
        source: src.name.trim(),
        apply: (val) => {
          target.name = val;
        }
      });
    }
    if (src.role?.trim()) {
      slots.push({
        source: src.role.trim(),
        apply: (val) => {
          target.role = val;
        }
      });
    }
    if (src.context?.trim()) {
      slots.push({
        source: src.context.trim(),
        apply: (val) => {
          target.context = val;
        }
      });
    }
    (src.bulletPoints ?? []).forEach((bullet, bIdx) => {
      if (bullet?.trim()) {
        slots.push({
          source: bullet.trim(),
          apply: (val) => {
            target.bulletPoints[bIdx] = val;
          }
        });
      }
    });
  });

  (resume.organizations ?? []).forEach((src, i) => {
    const target = working.organizations[i];
    if (!target) return;
    if (src.organization?.trim() && !PROPER_ENTITY_PREFIX_RE.test(src.organization.trim())) {
      slots.push({
        source: src.organization.trim(),
        apply: (val) => {
          target.organization = val;
        }
      });
    }
    if (src.role?.trim()) {
      slots.push({
        source: src.role.trim(),
        apply: (val) => {
          target.role = val;
        }
      });
    }
    (src.bulletPoints ?? []).forEach((bullet, bIdx) => {
      if (bullet?.trim()) {
        slots.push({
          source: bullet.trim(),
          apply: (val) => {
            target.bulletPoints[bIdx] = val;
          }
        });
      }
    });
  });

  (resume.certificationItems ?? []).forEach((src, i) => {
    const target = working.certificationItems[i];
    if (!target) return;
    if (src.name?.trim()) {
      slots.push({
        source: src.name.trim(),
        apply: (val) => {
          target.name = val;
        }
      });
    }
  });

  (resume.skills?.softSkills ?? []).forEach((skill, i) => {
    if (skill?.trim()) {
      slots.push({
        source: skill.trim(),
        apply: (val) => {
          working.skills.softSkills[i] = val;
        }
      });
    }
  });

  (resume.skills?.groups ?? []).forEach((grp, i) => {
    const targetGrp = working.skills.groups?.[i];
    if (targetGrp && grp.category?.trim()) {
      slots.push({
        source: grp.category.trim(),
        apply: (val) => {
          targetGrp.category = val;
        }
      });
    }
  });

  if (slots.length === 0) {
    return { profile: working, provider: "mymemory" };
  }

  const resolvedMap = new Map<string, string>();
  const toTranslate: string[] = [];
  let cachedProvider: NeuralTranslateProvider | null = null;

  for (const slot of slots) {
    const src = slot.source;
    if (resolvedMap.has(src)) continue;

    if (isAlreadyInTargetLanguage(src, targetLang)) {
      resolvedMap.set(src, src);
      continue;
    }

    const cached = readCache(targetLang, src);
    if (cached) {
      resolvedMap.set(src, cached.text);
      cachedProvider = cachedProvider ?? cached.provider;
      continue;
    }

    if (!toTranslate.includes(src)) {
      toTranslate.push(src);
    }
  }

  let activeProvider: NeuralTranslateProvider | null = cachedProvider;

  if (toTranslate.length > 0) {
    const deepLKey = process.env.DEEPL_API_KEY?.trim();
    const libreUrl = process.env.LIBRETRANSLATE_URL?.trim();
    const libreKey = process.env.LIBRETRANSLATE_API_KEY?.trim();
    const myMemoryEmail = process.env.MYMEMORY_EMAIL?.trim();

    let remaining = [...toTranslate];

    if (deepLKey && remaining.length > 0) {
      const results = await translateWithDeepL(remaining, targetLang, deepLKey);
      if (results) {
        activeProvider = "deepl";
        remaining.forEach((src, i) => {
          resolvedMap.set(src, results[i]);
          writeCache(targetLang, src, results[i], "deepl");
        });
        remaining = [];
      }
    }

    if (libreUrl && remaining.length > 0) {
      const results = await runWithConcurrency(remaining, 4, (seg) =>
        translateSingleWithLibreTranslate(seg, targetLang, libreUrl, libreKey)
      );
      const nextRemaining: string[] = [];
      remaining.forEach((src, i) => {
        const res = results[i];
        if (res) {
          activeProvider = activeProvider ?? "libretranslate";
          resolvedMap.set(src, res);
          writeCache(targetLang, src, res, "libretranslate");
        } else {
          nextRemaining.push(src);
        }
      });
      remaining = nextRemaining;
    }

    if (remaining.length > 0) {
      const results = await runWithConcurrency(remaining, 4, (seg) =>
        translateSingleWithMyMemory(seg, targetLang, myMemoryEmail)
      );
      let succeededCount = 0;
      remaining.forEach((src, i) => {
        const res = results[i];
        if (res) {
          succeededCount += 1;
          activeProvider = activeProvider ?? "mymemory";
          resolvedMap.set(src, res);
          writeCache(targetLang, src, res, "mymemory");
        }
      });
      if (succeededCount === 0 && !activeProvider) {
        return null;
      }
    }
  }

  for (const slot of slots) {
    const translated = resolvedMap.get(slot.source);
    if (translated) {
      slot.apply(translated);
    }
  }

  return {
    profile: working,
    provider: activeProvider ?? "mymemory"
  };
};
