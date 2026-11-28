import type { ResumeProfile } from "@/types/resume";

export type CondenseTargetPages = 1 | 2;
export type CondenseProvider =
  | "local_ai"
  | "gemini"
  | "openrouter"
  | "deterministic";

export type CondenseProfileOptions = {
  targetPages: CondenseTargetPages;
  lang: "id" | "en";
  targetReductionRatio: number;
  jobTitle?: string;
};

const ID_FILLER_PHRASES: Array<[RegExp, string]> = [
  [/^(?:bertanggung\s+jawab\s+(?:untuk|atas|dalam)\s+)/i, ""],
  [/^(?:berperan\s+aktif\s+dalam\s+)/i, ""],
  [/^(?:turut\s+membantu\s+(?:dalam\s+)?)/i, "Membantu "],
  [/\b(?:dalam\s+rangka\s+untuk|dengan\s+tujuan\s+untuk)\b/gi, "untuk"],
  [/\b(?:secara\s+efektif\s+dan\s+efisien|secara\s+optimal)\b/gi, ""],
  [/\b(?:yang\s+digunakan\s+untuk)\b/gi, "untuk"],
  [/\b(?:yang\s+berfokus\s+pada)\b/gi, "untuk"],
  [/\b(?:bersama\s+dengan\s+tim)\b/gi, "bersama tim"],
  [/\b(?:menggunakan\s+teknologi\s+seperti)\b/gi, "memakai"],
  [/\b(?:sehingga\s+dapat\s+meningkatkan)\b/gi, "dan meningkatkan"],
  [/\b(?:sehingga\s+mampu\s+mengurangi)\b/gi, "dan mengurangi"]
];

const EN_FILLER_PHRASES: Array<[RegExp, string]> = [
  [/^(?:responsible\s+for\s+)/i, ""],
  [/^(?:tasked\s+with\s+)/i, ""],
  [/^(?:assisted\s+in\s+(?:the\s+)?)/i, "Assisted "],
  [/\b(?:in\s+order\s+to|with\s+the\s+objective\s+of|for\s+the\s+purpose\s+of)\b/gi, "to"],
  [/\b(?:effectively\s+and\s+efficiently)\b/gi, ""],
  [/\b(?:various\s+different)\b/gi, "various"],
  [/\b(?:on\s+a\s+daily\s+basis)\b/gi, "daily"],
  [/\b(?:on\s+a\s+weekly\s+basis)\b/gi, "weekly"],
  [/\b(?:on\s+a\s+monthly\s+basis)\b/gi, "monthly"],
  [/\b(?:utilized\s+in\s+order\s+to)\b/gi, "using"]
];

const CLAUSE_SPLIT_RE = /(?:\s*[;,]\s*|\s+(?:yang|untuk|sehingga|serta|agar|while|which|that|to|for)\s+)/i;

const capitalizeStart = (value: string): string =>
  value ? `${value.charAt(0).toUpperCase()}${value.slice(1)}` : value;

const normalizeCondensedSentence = (value: string): string =>
  capitalizeStart(
    value
      .replace(/\s+/g, " ")
      .replace(/\s+([,.;!?])/g, "$1")
      .replace(/[,;:\-]+$/, "")
      .trim()
  );

const extractNumberTokens = (text: string): string[] =>
  (text.match(/\d+(?:[.,]\d+)?%?\+?/g) ?? []).map((n) => n.toLowerCase());

/**
 * Menerima hasil ringkasan AI hanya jika benar-benar lebih singkat, tidak kosong,
 * dan tidak mengarang angka/metrik baru yang tidak ada di teks asli.
 */
export const safeAcceptCondensedText = (original: string, candidate: string): string => {
  const orig = original.trim();
  const clean = candidate.trim().replace(/^[-•*\u2022]\s+/, "").trim();
  if (!orig || !clean) return orig;
  if (orig.length >= 30 && clean.length < 12) return orig;
  if (clean.length >= orig.length) return orig;

  const origNumbers = new Set(extractNumberTokens(orig));
  const candidateNumbers = extractNumberTokens(clean);
  const inventedNumber = candidateNumbers.some((num) => {
    if (origNumbers.has(num)) return false;
    const bare = num.replace(/[+%]/g, "");
    return !Array.from(origNumbers).some((o) => o.replace(/[+%]/g, "") === bare);
  });

  if (inventedNumber) return orig;
  return clean;
};

/**
 * Meringkas satu paragraf atau poin kalimat secara deterministik tanpa menghilangkan metrik angka.
 */
export const condenseTextDeterministic = (
  text: string,
  maxChars: number,
  lang: "id" | "en"
): string => {
  const clean = text.trim();
  if (!clean) return text;

  let working = clean;
  const rules = lang === "en" ? EN_FILLER_PHRASES : ID_FILLER_PHRASES;
  for (const [pattern, replacement] of rules) {
    working = working.replace(pattern, replacement);
  }
  working = normalizeCondensedSentence(working);

  if (working.length <= maxChars) {
    return working.endsWith(".") || clean.endsWith(".") ? (working.endsWith(".") ? working : `${working}.`) : working;
  }

  // Potong hanya pada batas klausa jika bagian yang dibuang tidak mengandung angka metrik.
  let best = working;
  const matches = Array.from(working.matchAll(new RegExp(CLAUSE_SPLIT_RE.source, "gi")));
  for (let i = matches.length - 1; i >= 0; i -= 1) {
    const idx = matches[i].index ?? 0;
    if (idx < Math.max(32, Math.floor(maxChars * 0.55))) continue;
    const head = working.slice(0, idx).trim();
    const tail = working.slice(idx).trim();
    if (head.length <= maxChars && !/\d/.test(tail)) {
      best = head;
      break;
    }
  }

  best = normalizeCondensedSentence(best);
  if (clean.endsWith(".") && best && !/[.!?]$/.test(best)) {
    best = `${best}.`;
  }

  return best.length < clean.length && best.length >= 12 ? best : clean;
};

export const countChangedProseFields = (before: ResumeProfile, after: ResumeProfile): number => {
  let count = 0;
  if (before.summary.trim() !== after.summary.trim()) count += 1;

  (before.workExperience ?? []).forEach((item, i) => {
    (item.bulletPoints ?? []).forEach((b, j) => {
      if (b.trim() !== (after.workExperience?.[i]?.bulletPoints?.[j] ?? "").trim()) count += 1;
    });
  });

  (before.projects ?? []).forEach((item, i) => {
    (item.bulletPoints ?? []).forEach((b, j) => {
      if (b.trim() !== (after.projects?.[i]?.bulletPoints?.[j] ?? "").trim()) count += 1;
    });
  });

  (before.organizations ?? []).forEach((item, i) => {
    (item.bulletPoints ?? []).forEach((b, j) => {
      if (b.trim() !== (after.organizations?.[i]?.bulletPoints?.[j] ?? "").trim()) count += 1;
    });
  });

  return count;
};

/**
 * Meringkas narasi CV (ringkasan & poin) secara lokal dengan tetap menjaga semua nama entitas,
 * alat kerja, tanggal, dan angka terukur agar lebih muat pada target halaman A4.
 */
export const condenseProfileDeterministic = (
  resume: ResumeProfile,
  options: CondenseProfileOptions
): { profile: ResumeProfile; changedFieldsCount: number } => {
  const ratio = Math.min(0.55, Math.max(0.15, options.targetReductionRatio));
  const summaryMaxChars = Math.round(330 - ratio * 180);
  const bulletMaxChars = Math.round(148 - ratio * 65);

  const condenseBullets = (bullets: string[]) =>
    bullets.map((b) => (b.trim() ? condenseTextDeterministic(b, bulletMaxChars, options.lang) : b));

  const nextSummary = resume.summary.trim()
    ? condenseTextDeterministic(resume.summary, summaryMaxChars, options.lang)
    : resume.summary;

  const condensed: ResumeProfile = {
    ...resume,
    summary: nextSummary,
    workExperience: (resume.workExperience ?? []).map((item) => ({
      ...item,
      bulletPoints: condenseBullets(item.bulletPoints ?? [])
    })),
    projects: (resume.projects ?? []).map((item) => ({
      ...item,
      bulletPoints: condenseBullets(item.bulletPoints ?? [])
    })),
    organizations: (resume.organizations ?? []).map((item) => ({
      ...item,
      bulletPoints: condenseBullets(item.bulletPoints ?? [])
    })),
    education: (resume.education ?? []).map((item) => ({
      ...item,
      achievements: item.achievements?.trim()
        ? condenseTextDeterministic(item.achievements, 95, options.lang)
        : item.achievements
    }))
  };

  return {
    profile: condensed,
    changedFieldsCount: countChangedProseFields(resume, condensed)
  };
};
