import type { ResumeProfile } from "@/types/resume";
import {
  condenseProfileDeterministic,
  countChangedProseFields,
  safeAcceptCondensedText,
  type CondenseTargetPages
} from "@/lib/ats/condenser";
import { findInventedSkills } from "@/lib/ats/hygiene";
import { detectLanguage } from "@/lib/ats/normalizer";
import { translateProfileDeterministic } from "@/lib/ats/translator";
import { runLocalChatCompletion, type ActiveLocalAiConfig } from "@/lib/local-ai/engine";

const isGetQueryConfig = (config: ActiveLocalAiConfig): boolean =>
  config.mode === "rest_api" && config.format === "get_query";

const isWrongOutputLanguage = (text: string, targetLang: "id" | "en"): boolean => {
  const detected = detectLanguage(text);
  return (targetLang === "id" && detected === "en") || (targetLang === "en" && detected === "id");
};

const PREAMBLE_KEYWORD_RE =
  /\b(?:here(?:'s| is)|below is|sure|certainly|of course|rewritten|improved|updated|tailored|translated|translation|summary|bullet|output|result|ats english|bahasa indonesia|berikut|tentu|baik|hasil|ringkasan|terjemahan|versi)\b/i;

const STANDALONE_LEADIN_RE =
  /^(?:sure|certainly|of course|here(?:'s| is)\b[^.!?]{0,100}|tentu|baiklah|berikut(?:\s+adalah)?\b[^.!?]{0,100})[!.:\s]*$/i;

const TRAILING_NOTE_RE =
  /^(?:[*_]{1,2})?(?:note|catatan|explanation|penjelasan|reason|alasan|tips?|disclaimer|key changes|perubahan)(?:[*_]{1,2})?\s*:/i;

const INLINE_LABEL_PREFIX_RE =
  /^(?:here(?:'s| is)\s+(?:the\s+)?(?:rewritten|improved|updated|tailored|translated)\s+(?:bullet(?:\s+point)?|summary|text|version)(?:\s+in\s+[^:]{1,40})?|(?:rewritten|improved|updated|tailored)\s+(?:bullet(?:\s+point)?|summary)|hasil(?:\s+perbaikan)?|output|summary|ringkasan|translation|terjemahan)\s*:\s*/i;

export const stripThinkingAndFences = (raw: string): string =>
  (raw ?? "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/```[a-zA-Z0-9_-]*\r?\n([\s\S]*?)```/g, "$1")
    .replace(/```/g, "")
    .trim();

export const isConversationalPreambleLine = (line: string): boolean => {
  const clean = line.trim().replace(/^[*_]+|[*_]+$/g, "").trim();
  if (!clean) return true;
  if (clean.endsWith(":") && clean.length <= 140 && PREAMBLE_KEYWORD_RE.test(clean)) {
    return true;
  }
  return STANDALONE_LEADIN_RE.test(clean);
};

export const isTrailingNoteLine = (line: string): boolean =>
  TRAILING_NOTE_RE.test(line.trim());

export const stripInlineLabelAndFormatting = (line: string): string => {
  let clean = line.trim();
  clean = clean.replace(/^(?:[-•\u2022]|\*(?!\*)|\d+[.)])\s+/, "").trim();
  clean = clean.replace(INLINE_LABEL_PREFIX_RE, "").trim();
  clean = clean.replace(/^["'`]+|["'`]+$/g, "").trim();
  clean = clean.replace(/^\*\*([\s\S]+)\*\*$/, "$1").replace(/^\*([\s\S]+)\*$/, "$1").trim();
  clean = clean.replace(/^(?:[-•\u2022]|\*(?!\*))\s+/, "").replace(/^["'`]+|["'`]+$/g, "").trim();
  return clean;
};

export const cleanAiSingleLineOutput = (raw: string): string => {
  const lines = stripThinkingAndFences(raw)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  while (lines.length > 0 && isConversationalPreambleLine(lines[0])) {
    lines.shift();
  }
  while (lines.length > 0 && isTrailingNoteLine(lines[lines.length - 1])) {
    lines.pop();
  }

  if (lines.length === 0) return "";

  const chosen = lines.find((l) => !l.endsWith(":")) ?? lines[0];
  const cleaned = stripInlineLabelAndFormatting(chosen);
  if (!cleaned || cleaned.endsWith(":") || isConversationalPreambleLine(cleaned)) {
    return "";
  }
  return cleaned;
};

export const cleanAiParagraphOutput = (raw: string): string => {
  const lines = stripThinkingAndFences(raw)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  while (lines.length > 0 && isConversationalPreambleLine(lines[0])) {
    lines.shift();
  }
  while (lines.length > 0 && isTrailingNoteLine(lines[lines.length - 1])) {
    lines.pop();
  }

  if (lines.length === 0) return "";

  const cleaned = lines
    .map((line) => stripInlineLabelAndFormatting(line))
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned || cleaned.endsWith(":") || isConversationalPreambleLine(cleaned)) {
    return "";
  }
  return cleaned;
};

export const rewriteBulletWithLocalAi = async (
  config: ActiveLocalAiConfig,
  params: {
    bullet: string;
    role: string;
    jobTitle: string;
    jobDescription: string;
    verifiedKeywords?: string[];
    targetKeywords?: string[];
    forbiddenSkills?: string[];
    targetLang: "id" | "en";
  }
): Promise<{ suggestion: string; note: string; inventedSkills: string[] }> => {
  const verified = params.verifiedKeywords ?? params.targetKeywords ?? [];
  const forbidden = params.forbiddenSkills ?? [];
  const kwText = verified.length ? verified.join(", ") : "-";
  const forbiddenText = forbidden.length ? forbidden.join(", ") : "";
  const langLabel = params.targetLang === "en" ? "ATS English" : "Bahasa Indonesia formal ATS";
  const strictLanguageRule =
    params.targetLang === "en"
      ? "Write the entire rewritten sentence STRICTLY in natural professional ATS English, even if the Original Bullet or job description is written in Indonesian. Keep technical/tool names intact."
      : "Tulis SELURUH kalimat hasil perbaikan dalam Bahasa Indonesia formal standar ATS, meskipun poin asli atau deskripsi lowongan berbahasa Inggris. Pertahankan istilah teknis/alat kerja apa adanya.";
  const actionRule =
    params.targetLang === "en"
      ? "Start with a strong English past/present ATS action verb (e.g. Developed, Built, Engineered, Coordinated, Analyzed)."
      : "Awali dengan kata kerja aktif Bahasa Indonesia (misal: Mengembangkan, Merancang, Membangun, Mengkoordinasikan, Mengoptimalkan).";

  const compactMode = isGetQueryConfig(config);
  const systemPrompt = compactMode
    ? `Rewrite ONE CV bullet strictly in ${langLabel} (Action + Tools + Result). ${strictLanguageRule} ONLY use skills from Original Bullet or Verified Candidate Skills. NEVER mention FORBIDDEN skills or invent metrics/tools. ${actionRule} Return ONLY ONE plain sentence. NO intro like 'Here is...'.`
    : `You are a strict, honest ATS Resume Coach. Rewrite ONE resume bullet point strictly in ${langLabel} using Google XYZ/STAR structure (Action + Context/Tools + Outcome).
STRICT RULES:
1. ${strictLanguageRule}
2. NEVER invent numbers, percentages, metrics, tools, or achievements not stated in the original bullet.
3. Only emphasize Verified Candidate Skills if they accurately describe what is already in the original bullet.
4. NEVER mention, add, or imply any skill listed under FORBIDDEN / UNOWNED SKILLS.
5. ${actionRule}
6. Return ONLY ONE plain single-line bullet sentence without bullet symbol, quotes, explanation, or intro/preamble like 'Here is...'.`;

  const userPrompt = `Required Output Language: ${langLabel}
Target Role: ${params.jobTitle || "General Role"}
Verified Candidate Skills (already in CV; emphasize only if relevant to this bullet): ${kwText}${
    forbiddenText
      ? `\nFORBIDDEN / UNOWNED SKILLS (candidate does NOT know these; NEVER mention, add, or imply them): ${forbiddenText}`
      : ""
  }
Target Job Context: ${(params.jobDescription || "").slice(0, compactMode ? 220 : 700)}
Candidate Source Role: ${params.role || "-"}
Original Bullet: ${params.bullet}`;

  const raw = await runLocalChatCompletion(
    config,
    [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt }
    ],
    { temperature: 0.25, maxTokens: 160 }
  );

  let cleaned = cleanAiSingleLineOutput(raw);
  if (!cleaned || cleaned.length < 10) {
    throw new Error("Model mengembalikan output tidak valid atau hanya kalimat pembuka. Coba susun ulang lagi.");
  }

  let inventedSkills = findInventedSkills(params.bullet, cleaned, forbidden);
  if (inventedSkills.length > 0) {
    try {
      const retryRaw = await runLocalChatCompletion(
        config,
        [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content: `${userPrompt}\nCORRECTION: Your previous draft wrongly mentioned unowned skills (${inventedSkills.join(
              ", "
            )}). Rewrite again strictly in ${langLabel} using ONLY skills and facts from the Original Bullet, and NEVER mention ${inventedSkills.join(
              ", "
            )}.`
          }
        ],
        { temperature: 0.15, maxTokens: 160 }
      );
      const retryCleaned = cleanAiSingleLineOutput(retryRaw);
      if (retryCleaned && retryCleaned.length >= 10) {
        cleaned = retryCleaned;
        inventedSkills = findInventedSkills(params.bullet, cleaned, forbidden);
      }
    } catch {
      // Tetap tampilkan peringatan jujur jika percobaan ulang gagal
    }
  }

  if (isWrongOutputLanguage(cleaned, params.targetLang)) {
    try {
      const langRetryRaw = await runLocalChatCompletion(
        config,
        [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content: `${userPrompt}\nLANGUAGE CORRECTION: Your previous output ("${cleaned}") was NOT written in ${langLabel}. Rewrite the exact same factual meaning STRICTLY in ${langLabel} without inventing any new skills or numbers.`
          }
        ],
        { temperature: 0.12, maxTokens: 160 }
      );
      const langRetryCleaned = cleanAiSingleLineOutput(langRetryRaw);
      if (langRetryCleaned && langRetryCleaned.length >= 10 && !isWrongOutputLanguage(langRetryCleaned, params.targetLang)) {
        cleaned = langRetryCleaned;
        inventedSkills = findInventedSkills(params.bullet, cleaned, forbidden);
      }
    } catch {
      // Abaikan jika percobaan ulang bahasa gagal
    }
  }

  const hasNumber = /\d/.test(cleaned);
  return {
    suggestion: cleaned,
    inventedSkills,
    note:
      inventedSkills.length > 0
        ? `Peringatan: AI sempat menyisipkan ${inventedSkills.join(", ")} yang belum ada di CV kamu. Hapus jika kamu memang belum menguasainya.`
        : hasNumber
        ? "Disusun ulang oleh AI selaras keahlian nyatamu dengan mempertahankan data asli."
        : "Disusun ulang oleh AI. Jika ada angka atau cakupan nyata dari pengalamanmu, kamu bisa menambahkannya manual."
  };
};

export const tailorSummaryWithLocalAi = async (
  config: ActiveLocalAiConfig,
  params: {
    summary: string;
    headline: string;
    jobTitle: string;
    companyName: string;
    matchedKeywords: string[];
    forbiddenSkills?: string[];
    targetLang: "id" | "en";
  }
): Promise<{ summary: string; inventedSkills: string[] }> => {
  const forbidden = params.forbiddenSkills ?? [];
  const forbiddenText = forbidden.length ? forbidden.join(", ") : "";
  const langLabel = params.targetLang === "en" ? "ATS English" : "Bahasa Indonesia formal ATS";
  const strictLanguageRule =
    params.targetLang === "en"
      ? "Write the entire tailored summary STRICTLY in natural professional ATS English, even if the Original Summary is written in Indonesian. Keep technical/tool names intact."
      : "Tulis SELURUH paragraf ringkasan dalam Bahasa Indonesia formal standar ATS, meskipun Ringkasan Asli berbahasa Inggris. Pertahankan nama keahlian/alat teknis apa adanya.";
  const systemPrompt = `You are an expert ATS Resume Writer. Tailor the candidate's existing profile summary to emphasize relevant real strengths for the target role strictly in ${langLabel}.
STRICT RULES:
1. ${strictLanguageRule}
2. Keep 2 to 4 concise sentences without first-person pronouns ("I", "Saya", "Aku").
3. NEVER fabricate years of experience, companies, GPA, tools, or metrics not already present in the original summary or matched facts.
4. NEVER mention, add, or claim any skill listed under FORBIDDEN / UNOWNED SKILLS.
5. Return ONLY the rewritten summary paragraph, with NO quotes, NO prefix labels, and NO intro/preamble like 'Here is...'.`;

  const userPrompt = `Required Output Language: ${langLabel}
Target Role: ${params.jobTitle || "-"} ${params.companyName ? `at ${params.companyName}` : ""}
Verified Matching Qualifications on Candidate CV: ${params.matchedKeywords.slice(0, 10).join(", ") || "-"}${
    forbiddenText ? `\nFORBIDDEN / UNOWNED SKILLS (NEVER mention or claim): ${forbiddenText}` : ""
  }
Candidate Headline: ${params.headline || "-"}
Original Summary: ${params.summary}`;

  const raw = await runLocalChatCompletion(
    config,
    [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt }
    ],
    { temperature: 0.25, maxTokens: 260 }
  );

  let cleaned = cleanAiParagraphOutput(raw);
  if (!cleaned || cleaned.length < 25) {
    throw new Error("Ringkasan dari model terlalu pendek atau tidak valid. Coba jalankan kembali.");
  }

  let inventedSkills = findInventedSkills(params.summary, cleaned, forbidden);
  if (inventedSkills.length > 0) {
    try {
      const retryRaw = await runLocalChatCompletion(
        config,
        [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content: `${userPrompt}\nCORRECTION: Your previous draft wrongly claimed unowned skills (${inventedSkills.join(
              ", "
            )}). Rewrite again strictly in ${langLabel} using ONLY real strengths from Original Summary and Verified Matching Qualifications, and NEVER mention ${inventedSkills.join(
              ", "
            )}.`
          }
        ],
        { temperature: 0.15, maxTokens: 260 }
      );
      const retryCleaned = cleanAiParagraphOutput(retryRaw);
      if (retryCleaned && retryCleaned.length >= 25) {
        cleaned = retryCleaned;
        inventedSkills = findInventedSkills(params.summary, cleaned, forbidden);
      }
    } catch {
      // Tetap kembalikan peringatan jika percobaan ulang gagal
    }
  }

  if (isWrongOutputLanguage(cleaned, params.targetLang)) {
    try {
      const langRetryRaw = await runLocalChatCompletion(
        config,
        [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content: `${userPrompt}\nLANGUAGE CORRECTION: Your previous output was NOT written in ${langLabel}. Rewrite the exact same factual summary STRICTLY in ${langLabel} without inventing any new skills or numbers.`
          }
        ],
        { temperature: 0.12, maxTokens: 260 }
      );
      const langRetryCleaned = cleanAiParagraphOutput(langRetryRaw);
      if (langRetryCleaned && langRetryCleaned.length >= 25 && !isWrongOutputLanguage(langRetryCleaned, params.targetLang)) {
        cleaned = langRetryCleaned;
        inventedSkills = findInventedSkills(params.summary, cleaned, forbidden);
      }
    } catch {
      // Abaikan jika percobaan ulang bahasa gagal
    }
  }

  return { summary: cleaned, inventedSkills };
};

const translateTextWithModel = async (
  config: ActiveLocalAiConfig,
  text: string,
  targetLang: "id" | "en"
): Promise<string> => {
  const clean = text.trim();
  if (!clean) return text;

  const targetName = targetLang === "en" ? "natural, ATS-industry English" : "Bahasa Indonesia baku standar ATS";
  const systemPrompt = `You are a professional ATS CV translator. The input may be in Indonesian, English, or mixed Indonesian-English. Translate ALL prose into fluent, natural ${targetName}. Keep all technical terms (frameworks, programming languages, SQL, API, HTML, CSS), company/university names, numbers, and dates exact. Return ONLY the translated text without quotes, intro/preamble, or explanations.`;

  const raw = await runLocalChatCompletion(
    config,
    [
      { role: "system", content: systemPrompt },
      { role: "user", content: clean }
    ],
    { temperature: 0.15, maxTokens: 320 }
  );

  const cleaned = cleanAiParagraphOutput(raw);
  return cleaned.length >= 2 ? cleaned : clean;
};

const translateIndexedChunk = async (
  config: ActiveLocalAiConfig,
  sources: string[],
  fallbacks: string[],
  targetLang: "id" | "en"
): Promise<string[]> => {
  const nonEmptyIndices: number[] = [];
  sources.forEach((b, idx) => {
    if (b.trim()) nonEmptyIndices.push(idx);
  });
  if (!nonEmptyIndices.length) return sources;

  const compactMode = isGetQueryConfig(config);
  const targetName = targetLang === "en" ? "natural, ATS-industry English" : "Bahasa Indonesia baku standar ATS";
  const result = [...fallbacks];
  const CHUNK_SIZE = compactMode ? 3 : 10;

  for (let start = 0; start < nonEmptyIndices.length; start += CHUNK_SIZE) {
    const slice = nonEmptyIndices.slice(start, start + CHUNK_SIZE);
    const numberedInput = slice
      .map((idx, pos) => `[${pos}] ${sources[idx].replace(/\s*\r?\n\s*/g, " ").trim()}`)
      .join("\n");

    try {
      const raw = await runLocalChatCompletion(
        config,
        [
          {
            role: "system",
            content: compactMode
              ? `Input [n] lines may be ID, EN, or mixed ID-EN. Translate ALL prose to ${targetName}. Keep [0], [1] prefixes and technical terms/numbers exact. Return ONLY numbered lines.`
              : `Input [n] entries may be Indonesian, English, or mixed Indonesian-English. Translate ALL prose in each entry to ${targetName}. Keep exact [0], [1], ... prefixes on separate lines. Preserve all proper company/university names, technical stack names, numbers, and metrics. Return ONLY the numbered lines.`
          },
          { role: "user", content: numberedInput }
        ],
        { temperature: 0.15, maxTokens: Math.min(900, 140 * slice.length) }
      );

      const parsedMap = new Map<number, string>();
      for (const line of stripThinkingAndFences(raw).split(/\r?\n/)) {
        const m = line.trim().match(/^\[(\d+)\]\s*(.+)$/);
        if (m) {
          parsedMap.set(Number(m[1]), stripInlineLabelAndFormatting(m[2]));
        }
      }

      if (parsedMap.size >= Math.ceil(slice.length / 2)) {
        slice.forEach((origIdx, pos) => {
          const translated = parsedMap.get(pos);
          if (translated && translated.length >= 2) {
            result[origIdx] = translated;
          }
        });
      }
    } catch {
      // Gunakan baseline deterministik jika chunk gagal
    }
  }

  return result;
};

/**
 * Menerjemahkan seluruh bagian prosais CV secara menyeluruh menggunakan model AI aktif,
 * dengan baseline deterministik sebagai pengaman anti-gagal di tiap kolom.
 */
export const translateProfileWithLocalAi = async (
  config: ActiveLocalAiConfig,
  resume: ResumeProfile,
  targetLang: "id" | "en",
  onProgress?: (statusText: string) => void
): Promise<ResumeProfile> => {
  const baseline = translateProfileDeterministic(resume, targetLang);

  onProgress?.("Menerjemahkan ringkasan & profil...");
  let headline = baseline.contact.headline ?? "";
  if (resume.contact.headline?.trim()) {
    try {
      headline = await translateTextWithModel(config, resume.contact.headline, targetLang);
    } catch {
      headline = baseline.contact.headline ?? "";
    }
  }

  let summary = baseline.summary;
  if (resume.summary.trim()) {
    try {
      summary = await translateTextWithModel(config, resume.summary, targetLang);
    } catch {
      summary = baseline.summary;
    }
  }

  onProgress?.("Menerjemahkan peran, pendidikan, judul proyek & sertifikasi...");
  type MetadataSetter = {
    source: string;
    fallback: string;
    apply: (val: string) => void;
  };
  const metaTasks: MetadataSetter[] = [];

  const workExperience = baseline.workExperience.map((item) => ({ ...item }));
  (resume.workExperience ?? []).forEach((src, i) => {
    if (src.role.trim()) {
      metaTasks.push({
        source: src.role,
        fallback: workExperience[i].role,
        apply: (val) => {
          workExperience[i].role = val;
        }
      });
    }
  });

  const education = baseline.education.map((item) => ({ ...item }));
  (resume.education ?? []).forEach((src, i) => {
    if (src.degree.trim()) {
      metaTasks.push({
        source: src.degree,
        fallback: education[i].degree,
        apply: (val) => {
          education[i].degree = val;
        }
      });
    }
    if (src.fieldOfStudy.trim()) {
      metaTasks.push({
        source: src.fieldOfStudy,
        fallback: education[i].fieldOfStudy,
        apply: (val) => {
          education[i].fieldOfStudy = val;
        }
      });
    }
    if (src.thesisTitle?.trim()) {
      metaTasks.push({
        source: src.thesisTitle,
        fallback: education[i].thesisTitle ?? src.thesisTitle,
        apply: (val) => {
          education[i].thesisTitle = val;
        }
      });
    }
    if (src.achievements?.trim()) {
      metaTasks.push({
        source: src.achievements,
        fallback: education[i].achievements ?? src.achievements,
        apply: (val) => {
          education[i].achievements = val;
        }
      });
    }
    (src.relevantCoursework ?? []).forEach((cw, cIdx) => {
      if (cw.trim()) {
        metaTasks.push({
          source: cw,
          fallback: education[i].relevantCoursework?.[cIdx] ?? cw,
          apply: (val) => {
            const next = [...(education[i].relevantCoursework ?? [])];
            next[cIdx] = val;
            education[i].relevantCoursework = next;
          }
        });
      }
    });
  });

  const projects = baseline.projects.map((item) => ({ ...item }));
  (resume.projects ?? []).forEach((src, i) => {
    if (src.name.trim()) {
      metaTasks.push({
        source: src.name,
        fallback: projects[i].name,
        apply: (val) => {
          projects[i].name = val;
        }
      });
    }
    if (src.role.trim()) {
      metaTasks.push({
        source: src.role,
        fallback: projects[i].role,
        apply: (val) => {
          projects[i].role = val;
        }
      });
    }
    if (src.context.trim()) {
      metaTasks.push({
        source: src.context,
        fallback: projects[i].context,
        apply: (val) => {
          projects[i].context = val;
        }
      });
    }
  });

  const organizations = baseline.organizations.map((item) => ({ ...item }));
  (resume.organizations ?? []).forEach((src, i) => {
    if (
      src.organization.trim() &&
      !/^(?:pt|cv|yayasan|kementerian|dinas|universitas|institut|politeknik)\b/i.test(src.organization.trim())
    ) {
      metaTasks.push({
        source: src.organization,
        fallback: organizations[i].organization,
        apply: (val) => {
          organizations[i].organization = val;
        }
      });
    }
    if (src.role.trim()) {
      metaTasks.push({
        source: src.role,
        fallback: organizations[i].role,
        apply: (val) => {
          organizations[i].role = val;
        }
      });
    }
  });

  const certificationItems = baseline.certificationItems.map((item) => ({ ...item }));
  (resume.certificationItems ?? []).forEach((src, i) => {
    if (src.name.trim()) {
      metaTasks.push({
        source: src.name,
        fallback: certificationItems[i].name,
        apply: (val) => {
          certificationItems[i].name = val;
        }
      });
    }
  });

  const skills = {
    ...baseline.skills,
    softSkills: [...(baseline.skills.softSkills ?? [])],
    groups: (baseline.skills.groups ?? []).map((g) => ({ ...g }))
  };
  (resume.skills.softSkills ?? []).forEach((soft, i) => {
    if (soft.trim()) {
      metaTasks.push({
        source: soft,
        fallback: skills.softSkills[i] ?? soft,
        apply: (val) => {
          skills.softSkills[i] = val;
        }
      });
    }
  });
  (resume.skills.groups ?? []).forEach((srcGrp, i) => {
    if (srcGrp.category.trim() && skills.groups[i]) {
      metaTasks.push({
        source: srcGrp.category,
        fallback: skills.groups[i].category,
        apply: (val) => {
          skills.groups[i].category = val;
        }
      });
    }
  });

  if (metaTasks.length > 0) {
    const metaResults = await translateIndexedChunk(
      config,
      metaTasks.map((t) => t.source),
      metaTasks.map((t) => t.fallback),
      targetLang
    );
    metaTasks.forEach((t, idx) => t.apply(metaResults[idx]));
  }

  for (let i = 0; i < (resume.workExperience ?? []).length; i += 1) {
    const src = resume.workExperience[i];
    const base = workExperience[i];
    onProgress?.(`Menerjemahkan pengalaman kerja ${i + 1}/${resume.workExperience.length}...`);
    const bullets = await translateIndexedChunk(
      config,
      src.bulletPoints ?? [],
      base.bulletPoints ?? [],
      targetLang
    );
    workExperience[i] = { ...base, bulletPoints: bullets };
  }

  for (let i = 0; i < (resume.projects ?? []).length; i += 1) {
    const src = resume.projects[i];
    const base = projects[i];
    onProgress?.(`Menerjemahkan proyek ${i + 1}/${resume.projects.length}...`);
    const bullets = await translateIndexedChunk(
      config,
      src.bulletPoints ?? [],
      base.bulletPoints ?? [],
      targetLang
    );
    projects[i] = { ...base, bulletPoints: bullets };
  }

  for (let i = 0; i < (resume.organizations ?? []).length; i += 1) {
    const src = resume.organizations[i];
    const base = organizations[i];
    onProgress?.(`Menerjemahkan organisasi ${i + 1}/${resume.organizations.length}...`);
    const bullets = await translateIndexedChunk(
      config,
      src.bulletPoints ?? [],
      base.bulletPoints ?? [],
      targetLang
    );
    organizations[i] = { ...base, bulletPoints: bullets };
  }

  onProgress?.("Menyelesaikan penyesuaian akhir...");
  return {
    ...baseline,
    contact: {
      ...resume.contact,
      headline
    },
    summary,
    workExperience,
    education,
    projects,
    organizations,
    certificationItems,
    skills
  };
};

const condenseIndexedChunk = async (
  config: ActiveLocalAiConfig,
  sources: string[],
  fallbacks: string[],
  lang: "id" | "en",
  reductionPercent: number
): Promise<string[]> => {
  const nonEmptyIndices: number[] = [];
  sources.forEach((b, idx) => {
    if (b.trim().length > 65) nonEmptyIndices.push(idx);
  });
  if (!nonEmptyIndices.length) return fallbacks;

  const compactMode = isGetQueryConfig(config);
  const langLabel = lang === "en" ? "English" : "Bahasa Indonesia";
  const result = [...fallbacks];
  const CHUNK_SIZE = compactMode ? 3 : 8;

  for (let start = 0; start < nonEmptyIndices.length; start += CHUNK_SIZE) {
    const slice = nonEmptyIndices.slice(start, start + CHUNK_SIZE);
    const numberedInput = slice
      .map((idx, pos) => `[${pos}] ${sources[idx].replace(/\s*\r?\n\s*/g, " ").trim()}`)
      .join("\n");

    try {
      const raw = await runLocalChatCompletion(
        config,
        [
          {
            role: "system",
            content: compactMode
              ? `Condense each [n] CV bullet by ~${reductionPercent}% in the SAME language (${langLabel}) so it fits 1 crisp line. Keep all numbers, metrics, and tech names exact. Never invent metrics. Return ONLY [n] lines.`
              : `You are an expert ATS Resume Editor. Condense each [n] CV bullet point by ~${reductionPercent}% into 1 crisp, high-impact ATS line (Action + Tool + Metric) in the SAME language as its input (${langLabel}). STRICT RULES: Keep ALL numbers, percentages, metrics, and tech stack names exact. NEVER invent facts. Keep exact [0], [1], ... prefixes on separate lines and return ONLY the numbered lines.`
          },
          { role: "user", content: numberedInput }
        ],
        { temperature: 0.15, maxTokens: Math.min(850, 110 * slice.length) }
      );

      const parsedMap = new Map<number, string>();
      for (const line of stripThinkingAndFences(raw).split(/\r?\n/)) {
        const m = line.trim().match(/^\[(\d+)\]\s*(.+)$/);
        if (m) {
          parsedMap.set(Number(m[1]), stripInlineLabelAndFormatting(m[2]));
        }
      }

      if (parsedMap.size >= Math.ceil(slice.length / 2)) {
        slice.forEach((origIdx, pos) => {
          const candidate = parsedMap.get(pos);
          if (candidate) {
            const accepted = safeAcceptCondensedText(sources[origIdx], candidate);
            if (accepted.length < sources[origIdx].trim().length) {
              result[origIdx] = accepted;
            }
          }
        });
      }
    } catch {
      // Gunakan fallback deterministik jika chunk gagal
    }
  }

  return result;
};

/**
 * Meringkas narasi CV (ringkasan & poin pengalaman/proyek/organisasi) memakai model AI lokal/aktif
 * agar muat pada target halaman A4 tanpa menghilangkan angka terukur maupun alat kerja.
 */
export const condenseProfileWithLocalAi = async (
  config: ActiveLocalAiConfig,
  resume: ResumeProfile,
  options: {
    targetPages: CondenseTargetPages;
    targetReductionRatio: number;
    lang: "id" | "en";
    jobTitle?: string;
  },
  onProgress?: (statusText: string) => void
): Promise<{ profile: ResumeProfile; changedFieldsCount: number }> => {
  const { profile: baseline } = condenseProfileDeterministic(resume, options);
  const reductionPercent = Math.round(Math.min(50, Math.max(18, options.targetReductionRatio * 100)));
  const langLabel = options.lang === "en" ? "English" : "Bahasa Indonesia";

  let summary = baseline.summary;
  if (resume.summary.trim().length > 140) {
    onProgress?.("Meringkas ringkasan profil...");
    try {
      const rawSummary = await runLocalChatCompletion(
        config,
        [
          {
            role: "system",
            content: `Condense this CV summary by ~${reductionPercent}% (around 2 concise sentences, max ~45 words) in the SAME language (${langLabel}). Preserve all degrees, GPA, years, and core tools. NEVER invent numbers or skills. Return ONLY the condensed paragraph.`
          },
          { role: "user", content: resume.summary.trim() }
        ],
        { temperature: 0.15, maxTokens: 180 }
      );
      const cleaned = cleanAiParagraphOutput(rawSummary);
      const accepted = safeAcceptCondensedText(resume.summary, cleaned);
      if (accepted.length < resume.summary.trim().length) {
        summary = accepted;
      }
    } catch {
      summary = baseline.summary;
    }
  }

  const workExperience = baseline.workExperience.map((item) => ({ ...item }));
  for (let i = 0; i < (resume.workExperience ?? []).length; i += 1) {
    const src = resume.workExperience[i];
    const base = workExperience[i];
    onProgress?.(`Meringkas pengalaman kerja ${i + 1}/${resume.workExperience.length}...`);
    const condensedBullets = await condenseIndexedChunk(
      config,
      src.bulletPoints ?? [],
      base.bulletPoints ?? [],
      options.lang,
      reductionPercent
    );
    workExperience[i] = { ...base, bulletPoints: condensedBullets };
  }

  const projects = baseline.projects.map((item) => ({ ...item }));
  for (let i = 0; i < (resume.projects ?? []).length; i += 1) {
    const src = resume.projects[i];
    const base = projects[i];
    onProgress?.(`Meringkas proyek ${i + 1}/${resume.projects.length}...`);
    const condensedBullets = await condenseIndexedChunk(
      config,
      src.bulletPoints ?? [],
      base.bulletPoints ?? [],
      options.lang,
      reductionPercent
    );
    projects[i] = { ...base, bulletPoints: condensedBullets };
  }

  const organizations = baseline.organizations.map((item) => ({ ...item }));
  for (let i = 0; i < (resume.organizations ?? []).length; i += 1) {
    const src = resume.organizations[i];
    const base = organizations[i];
    onProgress?.(`Meringkas organisasi ${i + 1}/${resume.organizations.length}...`);
    const condensedBullets = await condenseIndexedChunk(
      config,
      src.bulletPoints ?? [],
      base.bulletPoints ?? [],
      options.lang,
      reductionPercent
    );
    organizations[i] = { ...base, bulletPoints: condensedBullets };
  }

  const nextProfile: ResumeProfile = {
    ...baseline,
    summary,
    workExperience,
    projects,
    organizations
  };

  return {
    profile: nextProfile,
    changedFieldsCount: countChangedProseFields(resume, nextProfile)
  };
};
