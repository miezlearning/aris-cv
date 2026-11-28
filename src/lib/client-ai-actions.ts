import type { CvTemplate, ResumeProfile } from "@/types/resume";
import type { ActiveLocalAiConfig } from "@/lib/local-ai/engine";
import { condenseProfileWithLocalAi, translateProfileWithLocalAi } from "@/lib/local-ai/tasks";
import { buildResumeDocument, estimateA4Pages, type A4PageEstimate } from "@/lib/resume-document";

export const formatProviderLabel = (provider: string, modelId?: string): string => {
  if (modelId) return modelId;
  switch (provider) {
    case "gemini":
      return "Gemini AI";
    case "openrouter":
      return "OpenRouter AI";
    case "deepl":
      return "DeepL API";
    case "libretranslate":
      return "LibreTranslate API";
    case "mymemory":
      return "Neural Translate API";
    case "local_ai":
      return "Asisten AI";
    default:
      return "Kamus Lokal (Offline)";
  }
};

export const stripPiiFromResume = (resume: ResumeProfile): ResumeProfile => ({
  ...resume,
  contact: {
    fullName: "",
    headline: resume.contact.headline ?? "",
    email: "",
    phone: "",
    location: "",
    linkedinUrl: "",
    portfolioUrl: "",
    photoDataUrl: "",
    showPhoto: false
  }
});

const restorePiiContact = (original: ResumeProfile, translated: ResumeProfile): ResumeProfile => ({
  ...translated,
  contact: {
    ...original.contact,
    headline: translated.contact?.headline ?? original.contact.headline
  }
});

export const runProfileTranslation = async (params: {
  resume: ResumeProfile;
  targetLang: "id" | "en";
  activeLocalConfig: ActiveLocalAiConfig | null;
  signal?: AbortSignal;
  onProgress?: (text: string) => void;
}): Promise<{ profile: ResumeProfile; provider: string; providerLabel: string }> => {
  const { resume, targetLang, activeLocalConfig, signal, onProgress } = params;

  if (activeLocalConfig) {
    const localTranslated = await translateProfileWithLocalAi(
      activeLocalConfig,
      resume,
      targetLang,
      onProgress
    );
    return {
      profile: localTranslated,
      provider: "local_ai",
      providerLabel: activeLocalConfig.modelId
    };
  }

  const timeoutSignal = AbortSignal.timeout(28000);
  const combinedSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;

  const response = await fetch("/api/translate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      resume: stripPiiFromResume(resume),
      targetLang
    }),
    signal: combinedSignal
  });

  const json = await response.json().catch(() => ({}));
  if (!response.ok || !json?.success || !json?.data?.profile) {
    throw new Error(json?.error?.message || "Gagal menerjemahkan isi CV lewat API.");
  }

  const provider = String(json.data.provider ?? "deterministic");
  return {
    profile: restorePiiContact(resume, json.data.profile as ResumeProfile),
    provider,
    providerLabel: formatProviderLabel(provider)
  };
};

export const runProfileCondense = async (params: {
  resume: ResumeProfile;
  activeLocalConfig: ActiveLocalAiConfig | null;
  template: CvTemplate;
  activeLang: "id" | "en";
  targetPages: 1 | 2;
  jobTitle?: string;
  onProgress?: (text: string) => void;
}): Promise<{
  profile: ResumeProfile;
  provider: string;
  providerLabel: string;
  isDeterministic: boolean;
  changedFieldsCount: number;
  beforeEstimate: A4PageEstimate;
  afterEstimate: A4PageEstimate;
}> => {
  const { resume, activeLocalConfig, template, activeLang, targetPages, jobTitle, onProgress } = params;

  const beforeEstimate = estimateA4Pages(
    buildResumeDocument(resume, activeLang, { template, translateContent: false })
  );
  const targetLines = beforeEstimate.linesPerPage * targetPages * 0.92;
  const targetReductionRatio = Math.min(
    0.5,
    Math.max(0.18, 1 - targetLines / Math.max(1, beforeEstimate.lineEstimate))
  );

  let condensedProfile: ResumeProfile;
  let provider = "deterministic";
  let providerLabel = "Ringkas Otomatis";
  let changedFieldsCount = 0;

  if (activeLocalConfig) {
    const localRes = await condenseProfileWithLocalAi(
      activeLocalConfig,
      resume,
      { targetPages, targetReductionRatio, lang: activeLang, jobTitle },
      onProgress
    );
    condensedProfile = localRes.profile;
    changedFieldsCount = localRes.changedFieldsCount;
    provider = "local_ai";
    providerLabel = activeLocalConfig.modelId;
  } else {
    onProgress?.("Meringkas isi CV...");
    const response = await fetch("/api/condense", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        resume: stripPiiFromResume(resume),
        targetPages,
        targetReductionRatio,
        lang: activeLang,
        jobTitle
      }),
      signal: AbortSignal.timeout(25000)
    });

    const json = await response.json().catch(() => ({}));
    if (!response.ok || !json?.success || !json?.data?.profile) {
      throw new Error(json?.error?.message || "Gagal meringkas CV agar muat A4.");
    }

    condensedProfile = restorePiiContact(resume, json.data.profile as ResumeProfile);
    provider = String(json.data.provider ?? "deterministic");
    providerLabel =
      provider === "deterministic" ? "Ringkas Cepat Lokal" : formatProviderLabel(provider);
    changedFieldsCount = Number(json.data.changedFieldsCount ?? 0);
  }

  const afterEstimate = estimateA4Pages(
    buildResumeDocument(condensedProfile, activeLang, { template, translateContent: false })
  );

  return {
    profile: condensedProfile,
    provider,
    providerLabel,
    isDeterministic: provider === "deterministic",
    changedFieldsCount,
    beforeEstimate,
    afterEstimate
  };
};
