import type {
  JobTarget,
  MatchAnalytics,
  NormalizedJobQualifications,
  ResumeProfile,
  RewriteSuggestion
} from "@/types/resume";
import {
  analyzeMatch,
  buildAnalysis,
  generateRewriteSuggestions,
  normalizeJobDescription,
  toLegacyExtractedKeywords
} from "@/lib/analyzer";
import { ADMIN_RULES } from "@/lib/ats/taxonomy";
import {
  condenseProfileDeterministic,
  countChangedProseFields,
  safeAcceptCondensedText,
  type CondenseTargetPages
} from "@/lib/ats/condenser";
import { translateProfileDeterministic } from "@/lib/ats/translator";
import { translateResumeWithNeuralApi, type NeuralTranslateProvider } from "@/lib/server/translator-api";
import { unique } from "@/lib/text";

export type AnalysisProvider = "gemini" | "openrouter" | "deterministic";
export type TranslationProvider = AnalysisProvider | NeuralTranslateProvider;

export type AiAnalysisResult = {
  enrichedJob: JobTarget;
  analytics: MatchAnalytics;
  suggestions: RewriteSuggestion[];
  provider: AnalysisProvider;
};

export type AiRewriteResult = {
  suggestion: string;
  note: string;
  keywordsUsed: string[];
  provider: AnalysisProvider;
};

const callGemini = async (prompt: string, apiKey: string): Promise<string | null> => {
  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: "application/json"
          }
        }),
        signal: AbortSignal.timeout(12000)
      }
    );

    if (!response.ok) return null;
    const data = await response.json();
    const candidateText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    return typeof candidateText === "string" ? candidateText : null;
  } catch {
    return null;
  }
};

const callOpenRouter = async (prompt: string, apiKey: string): Promise<string | null> => {
  try {
    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        "HTTP-Referer": "https://aris-cv.vercel.app",
        "X-Title": "Aris CV"
      },
      body: JSON.stringify({
        model: "openai/gpt-4o-mini",
        messages: [{ role: "user", content: prompt }],
        response_format: { type: "json_object" },
        temperature: 0.2
      }),
      signal: AbortSignal.timeout(12000)
    });

    if (!response.ok) return null;
    const data = await response.json();
    const content = data?.choices?.[0]?.message?.content;
    return typeof content === "string" ? content : null;
  } catch {
    return null;
  }
};

const isAdministrativeNoise = (term: string): boolean =>
  ADMIN_RULES.some((rule) => rule.pattern.test(term));

/**
 * Analisis hybrid opsional.
 * Secara bawaan seluruh proses berjalan deterministik; jika API key AI dikonfigurasi di server,
 * AI hanya dipakai untuk memperkaya ekstraksi kualifikasi (tanpa membaca data pribadi) dan tidak pernah menimpa isolasi syarat administratif.
 */
export const runJobAnalysis = async (resume: ResumeProfile, job: JobTarget): Promise<AiAnalysisResult> => {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();

  if (geminiKey || openRouterKey) {
    const prompt = `Anda adalah sistem ATS Parser profesional untuk lowongan kerja Indonesia dan internasional.
Tugas: Ekstraksi kualifikasi dari iklan lowongan kerja di bawah ini ke dalam format JSON terstruktur.

ATURAN KETAT:
1. Pisahkan syarat berkas/administrasi (KTP, KK, SKCK, NPWP, FC Ijazah, Transkrip, Pas Foto, usia, gender, tinggi badan, domisili, SIM, status pernikahan) ke dalam "administrative_requirements" dan JANGAN masukkan ke hard skills.
2. "explicit_hard_skills_and_tools": hanya skill teknis, software, tools, metodologi, atau sertifikasi yang disebut langsung di teks.
3. "soft_skills_and_work_traits": sikap/karakter kerja (komunikasi, kerja tim, teliti, cekatan).
4. Jangan mengarang kualifikasi yang tidak tertulis.
5. Kembalikan HANYA JSON valid:
{
  "explicit_hard_skills_and_tools": ["string"],
  "soft_skills_and_work_traits": ["string"]
}

<job_title>${job.jobTitle || ""}</job_title>
<job_description>
${job.rawDescription.slice(0, 10000)}
</job_description>`;

    let aiRawJson: string | null = null;
    let provider: AnalysisProvider = "deterministic";

    if (geminiKey) {
      aiRawJson = await callGemini(prompt, geminiKey);
      if (aiRawJson) provider = "gemini";
    }

    if (!aiRawJson && openRouterKey) {
      aiRawJson = await callOpenRouter(prompt, openRouterKey);
      if (aiRawJson) provider = "openrouter";
    }

    if (aiRawJson) {
      try {
        const parsed = JSON.parse(aiRawJson) as {
          explicit_hard_skills_and_tools?: unknown;
          soft_skills_and_work_traits?: unknown;
        };

        const localNorm = normalizeJobDescription(job.rawDescription, job.jobTitle);
        const aiHard = Array.isArray(parsed.explicit_hard_skills_and_tools)
          ? parsed.explicit_hard_skills_and_tools
              .filter((v): v is string => typeof v === "string" && v.trim().length > 1)
              .filter((v) => !isAdministrativeNoise(v))
          : [];
        const aiSoft = Array.isArray(parsed.soft_skills_and_work_traits)
          ? parsed.soft_skills_and_work_traits
              .filter((v): v is string => typeof v === "string" && v.trim().length > 1)
              .filter((v) => !isAdministrativeNoise(v))
          : [];

        const mergedNorm: NormalizedJobQualifications = {
          ...localNorm,
          explicit_hard_skills_and_tools: unique([
            ...localNorm.explicit_hard_skills_and_tools,
            ...aiHard
          ]).slice(0, 30),
          soft_skills_and_work_traits: unique([
            ...localNorm.soft_skills_and_work_traits,
            ...aiSoft
          ]).slice(0, 14)
        };

        const mergedJob: JobTarget = {
          ...job,
          normalized: mergedNorm,
          extractedKeywords: toLegacyExtractedKeywords(mergedNorm)
        };

        // Hitung match langsung memakai mergedJob tanpa menimpa ulang hasil AI
        const analytics = analyzeMatch(resume, mergedJob);
        const suggestions = generateRewriteSuggestions(resume, analytics);

        return {
          enrichedJob: mergedJob,
          analytics,
          suggestions,
          provider
        };
      } catch {
        // Lanjut ke engine deterministik lokal
      }
    }
  }

  const localAnalysis = buildAnalysis(resume, job);
  return {
    enrichedJob: localAnalysis.enrichedJob,
    analytics: localAnalysis.analytics,
    suggestions: localAnalysis.suggestions,
    provider: "deterministic"
  };
};

export const rewriteBulletPoint = async (
  bullet: string,
  role?: string,
  jobTitle?: string,
  targetKeywords?: string[],
  targetLang: "id" | "en" = "id"
): Promise<AiRewriteResult> => {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();

  if (geminiKey || openRouterKey) {
    const langDirective =
      targetLang === "en"
        ? "Bahasa output WAJIB: ATS English (Inggris profesional formal). Mulai dengan kata kerja aksi lampau/aktif Bahasa Inggris (Developed, Built, Engineered, Coordinated, Analyzed)."
        : "Bahasa output WAJIB: Bahasa Indonesia formal standar ATS. Mulai dengan kata kerja aktif Bahasa Indonesia (Merancang, Mengembangkan, Membangun, Mengelola, Mengoptimalkan).";

    const prompt = `Anda adalah pakar penulisan resume profesional untuk fresh graduate maupun kandidat berpengalaman di Indonesia.
Tugas: Susun ulang poin pengalaman/proyek/organisasi berikut memakai formula Google XYZ / STAR.

ATURAN ANTI-HALUSINASI (WAJIB):
1. DILARANG mengarang angka, metrik, alat baru, atau pencapaian yang tidak tertulis di kalimat asli.
2. Jika kalimat asli tidak punya angka, jangan mengarang angka. Berikan saran kalimat aktif yang kuat lalu tulis catatan agar pengguna melengkapi angka jika datanya memang ada.
3. ${langDirective} Hapus pembuka pasif seperti "Bertanggung jawab untuk" atau "Responsible for".
4. Konteks peran: "${role || jobTitle || "Pelamar"}".
5. Kata kunci relevan yang bisa dipertahankan jika memang sesuai: ${(targetKeywords ?? []).join(", ") || "sesuai kalimat asli"}.

Berikan output HANYA JSON:
{
  "suggestion": "Kalimat hasil restrukturisasi",
  "note": "Catatan singkat panduan",
  "keywordsUsed": ["kata kunci yang ada di kalimat"]
}

<original_bullet>
${bullet}
</original_bullet>`;

    let aiRawJson: string | null = null;
    let provider: AnalysisProvider = "deterministic";

    if (geminiKey) {
      aiRawJson = await callGemini(prompt, geminiKey);
      if (aiRawJson) provider = "gemini";
    }

    if (!aiRawJson && openRouterKey) {
      aiRawJson = await callOpenRouter(prompt, openRouterKey);
      if (aiRawJson) provider = "openrouter";
    }

    if (aiRawJson) {
      try {
        const parsed = JSON.parse(aiRawJson);
        if (typeof parsed.suggestion === "string" && parsed.suggestion.trim()) {
          return {
            suggestion: parsed.suggestion.trim(),
            note: typeof parsed.note === "string" ? parsed.note : "Disusun dengan pola Google XYZ.",
            keywordsUsed: Array.isArray(parsed.keywordsUsed) ? parsed.keywordsUsed : [],
            provider
          };
        }
      } catch {
        // Fallback deterministik lokal
      }
    }
  }

  const dummyResume: ResumeProfile = {
    experienceLevel: "fresh_graduate",
    contact: { fullName: "", email: "", phone: "", location: "", linkedinUrl: "", portfolioUrl: "" },
    summary: "",
    workExperience: [
      {
        id: "temp",
        company: "",
        role: role || "",
        startDate: "",
        endDate: "",
        isCurrent: false,
        bulletPoints: [bullet]
      }
    ],
    education: [],
    projects: [],
    organizations: [],
    certificationItems: [],
    skills: { hardSkills: [], softSkills: [], tools: [] }
  };

  const dummyJob: JobTarget = {
    jobTitle: jobTitle || "",
    companyName: "",
    rawDescription: (targetKeywords ?? []).join(" "),
    extractedKeywords: {
      requiredHardSkills: targetKeywords ?? [],
      domainKeywords: [],
      softSkills: []
    }
  };

  const analysis = buildAnalysis(dummyResume, dummyJob);
  const matched = analysis.suggestions[0];

  if (matched) {
    return {
      suggestion: matched.suggestion,
      note: matched.note || "Disusun ulang dengan struktur kata kerja aksi.",
      keywordsUsed: matched.keywordsUsed,
      provider: "deterministic"
    };
  }

  return {
    suggestion: bullet,
    note: "Kalimat sudah memiliki susunan yang baik.",
    keywordsUsed: [],
    provider: "deterministic"
  };
};

export type AiTranslateResult = {
  profile: ResumeProfile;
  provider: TranslationProvider;
};

/**
 * Menerjemahkan konten CV ke bahasa target berstandar industri ATS (tanpa PII).
 * Urutan prioritas: Gemini / OpenRouter (jika key server tersedia) -> Neural Translate API (DeepL / LibreTranslate / MyMemory)
 * -> kamus deterministik lokal sebagai cadangan terakhir.
 */
export const translateResumeWithAi = async (
  resume: ResumeProfile,
  targetLang: "id" | "en" = "en"
): Promise<AiTranslateResult> => {
  const baseline = translateProfileDeterministic(resume, targetLang);
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();

  if (geminiKey || openRouterKey) {
    const payloadToTranslate = {
      headline: resume.contact?.headline ?? "",
      summary: resume.summary ?? "",
      workExperience: (resume.workExperience ?? []).map((item) => ({
        id: item.id,
        role: item.role,
        company: item.company,
        startDate: item.startDate,
        endDate: item.endDate,
        bulletPoints: item.bulletPoints
      })),
      education: (resume.education ?? []).map((item) => ({
        id: item.id,
        degree: item.degree,
        fieldOfStudy: item.fieldOfStudy,
        graduationDate: item.graduationDate,
        thesisTitle: item.thesisTitle ?? "",
        relevantCoursework: item.relevantCoursework ?? [],
        achievements: item.achievements ?? ""
      })),
      projects: (resume.projects ?? []).map((item) => ({
        id: item.id,
        name: item.name,
        role: item.role,
        context: item.context,
        period: item.period,
        technologies: item.technologies,
        bulletPoints: item.bulletPoints
      })),
      organizations: (resume.organizations ?? []).map((item) => ({
        id: item.id,
        organization: item.organization,
        role: item.role,
        startDate: item.startDate ?? "",
        endDate: item.endDate ?? "",
        period: item.period,
        bulletPoints: item.bulletPoints
      })),
      certificationItems: (resume.certificationItems ?? []).map((item) => ({
        id: item.id,
        name: item.name,
        year: item.year
      })),
      skills: resume.skills
    };

    const langDirective =
      targetLang === "en"
        ? `Task: Translate all resume content below (whether Indonesian, English, or mixed) into crisp, natural, ATS-industry standard English.\n3. Start bullets with strong past/present ATS action verbs (Developed, Built, Managed, Coordinated, Configured, Analyzed, etc.).\n4. Use standard English academic/industry terms (e.g. Informatics Engineering, Undergraduate Thesis Project, Bachelor's Degree, Present).`
        : `Task: Translate all resume content below (whether English, Indonesian, or mixed) into crisp, formal, ATS-industry standard Indonesian (Bahasa Indonesia baku).\n3. Start bullets with strong Indonesian active verbs (Merancang, Mengembangkan, Membangun, Mengelola, Mengkoordinasikan, Mengoptimalkan, etc.).\n4. Use standard Indonesian academic/industry terms (e.g. S1 Informatika, Proyek Tugas Akhir, Sekarang) while keeping programming/tool names unchanged.`;

    const prompt = `You are an expert ATS Resume Writer & Bilingual Career Translator.
${langDirective}

STRICT GUARDRAILS:
1. NEVER invent or alter numbers, percentages, metrics, dates, company/university proper names, or skills.
2. Keep exact array lengths and "id" values matching the input JSON.
5. Return ONLY valid JSON with the exact same keys as input:
${JSON.stringify(payloadToTranslate)}`;

    let aiRawJson: string | null = null;
    let provider: AnalysisProvider = "deterministic";

    if (geminiKey) {
      aiRawJson = await callGemini(prompt, geminiKey);
      if (aiRawJson) provider = "gemini";
    }

    if (!aiRawJson && openRouterKey) {
      aiRawJson = await callOpenRouter(prompt, openRouterKey);
      if (aiRawJson) provider = "openrouter";
    }

    if (aiRawJson) {
      try {
        const parsed = JSON.parse(aiRawJson);
        const mergeById = <T extends { id: string }>(orig: T[], incoming: unknown, apply: (o: T, inc: Record<string, unknown>) => T): T[] => {
          if (!Array.isArray(incoming)) return orig;
          return orig.map((o, idx) => {
            const match = incoming.find((x) => x && typeof x === "object" && (x as { id?: string }).id === o.id) ?? incoming[idx];
            return match && typeof match === "object" ? apply(o, match as Record<string, unknown>) : o;
          });
        };

        const merged: ResumeProfile = {
          ...baseline,
          contact: {
            ...resume.contact,
            headline: typeof parsed.headline === "string" ? parsed.headline.trim() : baseline.contact.headline
          },
          summary: typeof parsed.summary === "string" ? parsed.summary.trim() : baseline.summary,
          workExperience: mergeById(baseline.workExperience, parsed.workExperience, (o, inc) => ({
            ...o,
            role: typeof inc.role === "string" ? inc.role : o.role,
            company: typeof inc.company === "string" ? inc.company : o.company,
            startDate: typeof inc.startDate === "string" ? inc.startDate : o.startDate,
            endDate: typeof inc.endDate === "string" ? inc.endDate : o.endDate,
            bulletPoints: Array.isArray(inc.bulletPoints)
              ? inc.bulletPoints.map((b, i) => (typeof b === "string" ? b : o.bulletPoints[i] ?? ""))
              : o.bulletPoints
          })),
          education: mergeById(baseline.education, parsed.education, (o, inc) => ({
            ...o,
            degree: typeof inc.degree === "string" ? inc.degree : o.degree,
            fieldOfStudy: typeof inc.fieldOfStudy === "string" ? inc.fieldOfStudy : o.fieldOfStudy,
            graduationDate: typeof inc.graduationDate === "string" ? inc.graduationDate : o.graduationDate,
            thesisTitle: typeof inc.thesisTitle === "string" ? inc.thesisTitle : o.thesisTitle,
            relevantCoursework: Array.isArray(inc.relevantCoursework)
              ? inc.relevantCoursework.filter((c): c is string => typeof c === "string")
              : o.relevantCoursework,
            achievements: typeof inc.achievements === "string" ? inc.achievements : o.achievements
          })),
          projects: mergeById(baseline.projects, parsed.projects, (o, inc) => ({
            ...o,
            name: typeof inc.name === "string" ? inc.name : o.name,
            role: typeof inc.role === "string" ? inc.role : o.role,
            context: typeof inc.context === "string" ? inc.context : o.context,
            period: typeof inc.period === "string" ? inc.period : o.period,
            technologies: Array.isArray(inc.technologies)
              ? inc.technologies.filter((t): t is string => typeof t === "string")
              : o.technologies,
            bulletPoints: Array.isArray(inc.bulletPoints)
              ? inc.bulletPoints.map((b, i) => (typeof b === "string" ? b : o.bulletPoints[i] ?? ""))
              : o.bulletPoints
          })),
          organizations: mergeById(baseline.organizations, parsed.organizations, (o, inc) => ({
            ...o,
            organization: typeof inc.organization === "string" ? inc.organization : o.organization,
            role: typeof inc.role === "string" ? inc.role : o.role,
            startDate: typeof inc.startDate === "string" ? inc.startDate : o.startDate,
            endDate: typeof inc.endDate === "string" ? inc.endDate : o.endDate,
            period: typeof inc.period === "string" ? inc.period : o.period,
            bulletPoints: Array.isArray(inc.bulletPoints)
              ? inc.bulletPoints.map((b, i) => (typeof b === "string" ? b : o.bulletPoints[i] ?? ""))
              : o.bulletPoints
          })),
          certificationItems: mergeById(baseline.certificationItems, parsed.certificationItems, (o, inc) => ({
            ...o,
            name: typeof inc.name === "string" ? inc.name : o.name,
            year: typeof inc.year === "string" ? inc.year : o.year
          })),
          skills:
            parsed.skills && typeof parsed.skills === "object"
              ? {
                  hardSkills: Array.isArray(parsed.skills.hardSkills) ? parsed.skills.hardSkills : baseline.skills.hardSkills,
                  tools: Array.isArray(parsed.skills.tools) ? parsed.skills.tools : baseline.skills.tools,
                  softSkills: Array.isArray(parsed.skills.softSkills) ? parsed.skills.softSkills : baseline.skills.softSkills,
                  groups: Array.isArray(parsed.skills.groups) ? parsed.skills.groups : baseline.skills.groups
                }
              : baseline.skills
        };

        return { profile: merged, provider };
      } catch {
        // Lanjut ke Neural Translate API
      }
    }
  }

  const neuralResult = await translateResumeWithNeuralApi(resume, targetLang);
  if (neuralResult) {
    return neuralResult;
  }

  return { profile: baseline, provider: "deterministic" };
};

export type AiCondenseResult = {
  profile: ResumeProfile;
  provider: AnalysisProvider;
  changedFieldsCount: number;
};

/**
 * Meringkas narasi CV agar muat pada target halaman A4 (1 atau 2 halaman) tanpa mengarang fakta atau menghapus angka.
 */
export const condenseResumeWithAi = async (
  resume: ResumeProfile,
  options: {
    targetPages: CondenseTargetPages;
    targetReductionRatio: number;
    lang: "id" | "en";
    jobTitle?: string;
  }
): Promise<AiCondenseResult> => {
  const { profile: baseline } = condenseProfileDeterministic(resume, options);
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();
  const reductionPercent = Math.round(Math.min(50, Math.max(18, options.targetReductionRatio * 100)));

  if (geminiKey || openRouterKey) {
    const payload = {
      summary: resume.summary ?? "",
      workExperience: (resume.workExperience ?? []).map((item) => ({
        id: item.id,
        bulletPoints: item.bulletPoints
      })),
      projects: (resume.projects ?? []).map((item) => ({
        id: item.id,
        bulletPoints: item.bulletPoints
      })),
      organizations: (resume.organizations ?? []).map((item) => ({
        id: item.id,
        bulletPoints: item.bulletPoints
      }))
    };

    const langLabel = options.lang === "en" ? "English" : "Indonesian";
    const prompt = `You are an expert ATS Resume Editor helping a candidate fit their CV cleanly onto ${options.targetPages} A4 page(s).
Task: Condense the summary and bullet points below by roughly ${reductionPercent}% so every bullet becomes 1 crisp, high-impact ATS line (Action + Tool + Metric).

STRICT GUARDRAILS:
1. Keep the EXACT same language for each entry (${langLabel}, or matching the original sentence).
2. NEVER invent numbers, percentages, metrics, tools, or claims. Keep ALL existing numbers and tech stack names intact.
3. Keep exact array lengths and "id" values matching the input JSON.
4. Return ONLY valid JSON with the exact same keys as input:
${JSON.stringify(payload)}`;

    let aiRawJson: string | null = null;
    let provider: AnalysisProvider = "deterministic";

    if (geminiKey) {
      aiRawJson = await callGemini(prompt, geminiKey);
      if (aiRawJson) provider = "gemini";
    }
    if (!aiRawJson && openRouterKey) {
      aiRawJson = await callOpenRouter(prompt, openRouterKey);
      if (aiRawJson) provider = "openrouter";
    }

    if (aiRawJson) {
      try {
        const parsed = JSON.parse(aiRawJson);
        const mergeBullets = <T extends { id: string; bulletPoints: string[] }>(
          origItems: T[],
          baseItems: T[],
          incoming: unknown
        ): T[] => {
          if (!Array.isArray(incoming)) return baseItems;
          return origItems.map((orig, idx) => {
            const base = baseItems[idx] ?? orig;
            const match =
              incoming.find((x) => x && typeof x === "object" && (x as { id?: string }).id === orig.id) ??
              incoming[idx];
            if (!match || typeof match !== "object") return base;
            const incBullets = (match as { bulletPoints?: unknown }).bulletPoints;
            if (!Array.isArray(incBullets)) return base;
            return {
              ...orig,
              bulletPoints: (orig.bulletPoints ?? []).map((origBullet, bIdx) => {
                const candidate = typeof incBullets[bIdx] === "string" ? incBullets[bIdx] : "";
                const accepted = safeAcceptCondensedText(origBullet, candidate);
                return accepted.length < origBullet.trim().length ? accepted : (base.bulletPoints[bIdx] ?? origBullet);
              })
            };
          });
        };

        const rawSummary = typeof parsed.summary === "string" ? parsed.summary : "";
        const acceptedSummary = safeAcceptCondensedText(resume.summary ?? "", rawSummary);
        const finalSummary =
          acceptedSummary.length < (resume.summary ?? "").trim().length ? acceptedSummary : baseline.summary;

        const merged: ResumeProfile = {
          ...baseline,
          summary: finalSummary,
          workExperience: mergeBullets(resume.workExperience ?? [], baseline.workExperience, parsed.workExperience),
          projects: mergeBullets(resume.projects ?? [], baseline.projects, parsed.projects),
          organizations: mergeBullets(resume.organizations ?? [], baseline.organizations, parsed.organizations)
        };

        return {
          profile: merged,
          provider,
          changedFieldsCount: countChangedProseFields(resume, merged)
        };
      } catch {
        // Fallback ke condenser deterministik lokal
      }
    }
  }

  return {
    profile: baseline,
    provider: "deterministic",
    changedFieldsCount: countChangedProseFields(resume, baseline)
  };
};
