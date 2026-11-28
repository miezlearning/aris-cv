import type { CvLanguage, CvTemplate, DetectedLanguage, ResumeProfile } from "@/types/resume";
import { containsTermBoundary, normalizeForMatch } from "@/lib/ats/synonyms";
import {
  ENGLISH_MARKERS,
  INDONESIAN_MARKERS,
  translateProfileDeterministic
} from "@/lib/ats/translator";
import { resolveOrganizationDates } from "@/lib/chronology";
import { compact } from "@/lib/text";

export type SectionKey =
  | "summary"
  | "education"
  | "experience"
  | "projects"
  | "organizations"
  | "certifications"
  | "skills";

export type ResumeEntry = {
  /** Contoh: "Frontend Web Intern | PT Mitra Sehat Digital, Semarang". */
  title: string;
  /** Bagian utama judul entri (dicetak tebal di template ATS). */
  titlePrimary?: string;
  /** Bagian sekunder judul entri setelah pemisah (perusahaan/instansi/peran). */
  titleSecondary?: string;
  /** Contoh: "Aug 2024 - Dec 2024". */
  meta: string;
  /** Baris catatan utama (untuk kompatibilitas). */
  note: string;
  /** Baris catatan terstruktur (misal IPK, Tugas Akhir, Mata Kuliah, Teknologi). */
  notes: string[];
  bullets: string[];
};

export type ResumeSection = {
  sectionKey: SectionKey;
  heading: string;
  paragraphs: string[];
  entries: ResumeEntry[];
};

export type ResumeDocument = {
  language: "id" | "en";
  template: CvTemplate;
  name: string;
  headline: string;
  /** Kontak digabung satu baris dengan pemisah pipa (|). */
  contact: string;
  photoDataUrl: string;
  sections: ResumeSection[];
  isEmpty: boolean;
};

/** Ukuran dan warna dasar yang dipakai bersama oleh PDF, DOCX, dan Pratinjau. */
export const DOC_STYLE = {
  pdfFont: "Helvetica",
  pdfSerifFont: "Times-Roman",
  docxFont: "Arial",
  docxSerifFont: "Times New Roman",
  bodySizePt: 9.5,
  nameSizePt: 18,
  headlineSizePt: 10,
  headingSizePt: 10,
  metaSizePt: 9.5,
  marginIn: 0.58,
  ink: "#000000",
  metaInk: "#222222",
  ruleStrong: "#000000",
  ruleSoft: "#000000"
} as const;

type DocLabels = {
  summary: string;
  education: string;
  experience: string;
  projects: string;
  organizations: string;
  certifications: string;
  certificationsCompact: string;
  skills: string;
  present: string;
  gpa: string;
  thesis: string;
  coursework: string;
  achievements: string;
  techStack: string;
  link: string;
  hardSkills: string;
  tools: string;
  softSkills: string;
  internTag: string;
  freelanceTag: string;
  parttimeTag: string;
};

const DOC_LABELS: Record<"id" | "en", DocLabels> = {
  id: {
    summary: "RINGKASAN PROFIL",
    education: "PENDIDIKAN",
    experience: "PENGALAMAN KERJA & MAGANG",
    projects: "PROYEK & STUDI KASUS",
    organizations: "ORGANISASI & KEPANITIAAN",
    certifications: "PELATIHAN & SERTIFIKASI",
    certificationsCompact: "SERTIFIKASI",
    skills: "KEAHLIAN",
    present: "Sekarang",
    gpa: "IPK",
    thesis: "Tugas Akhir",
    coursework: "Mata Kuliah Relevan",
    achievements: "Prestasi",
    techStack: "Teknologi",
    link: "Tautan",
    hardSkills: "Keahlian Teknis",
    tools: "Alat & Perangkat Lunak",
    softSkills: "Kompetensi Pendukung",
    internTag: "Magang",
    freelanceTag: "Freelance",
    parttimeTag: "Paruh Waktu"
  },
  en: {
    summary: "SUMMARY",
    education: "EDUCATION",
    experience: "WORK EXPERIENCE",
    projects: "PROJECTS & CASE STUDIES",
    organizations: "LEADERSHIP & ORGANIZATIONS",
    certifications: "CERTIFICATIONS & TRAINING",
    certificationsCompact: "CERTIFICATIONS",
    skills: "SKILLS",
    present: "Present",
    gpa: "GPA",
    thesis: "Thesis",
    coursework: "Relevant Coursework",
    achievements: "Achievements",
    techStack: "Technologies",
    link: "Link",
    hardSkills: "Technical Skills",
    tools: "Tools & Software",
    softSkills: "Soft Skills",
    internTag: "Internship",
    freelanceTag: "Freelance",
    parttimeTag: "Part-time"
  }
};

const collectResumeProseCorpus = (resume?: ResumeProfile): string => {
  if (!resume) return "";
  return [
    resume.contact?.headline ?? "",
    resume.summary ?? "",
    ...(resume.workExperience ?? []).flatMap((w) => [w.role, ...(w.bulletPoints ?? [])]),
    ...(resume.projects ?? []).flatMap((p) => [p.name, p.role, p.context, ...(p.bulletPoints ?? [])]),
    ...(resume.organizations ?? []).flatMap((o) => [o.role, ...(o.bulletPoints ?? [])]),
    ...(resume.education ?? []).flatMap((e) => [
      e.degree,
      e.fieldOfStudy,
      e.thesisTitle ?? "",
      e.achievements ?? ""
    ])
  ]
    .filter(Boolean)
    .join(" ");
};

export const detectResumeProseLanguage = (resume?: ResumeProfile): DetectedLanguage => {
  const corpus = collectResumeProseCorpus(resume);
  const norm = normalizeForMatch(corpus);
  if (!norm) return "id";

  const idHits = INDONESIAN_MARKERS.filter((w) => containsTermBoundary(norm, w)).length;
  const enHits = ENGLISH_MARKERS.filter((w) => containsTermBoundary(norm, w)).length;

  if (idHits >= 2 && enHits >= 2) {
    if (enHits >= idHits * 2.2) return "en";
    if (idHits >= enHits * 2.2) return "id";
    return "mixed";
  }

  return enHits > idHits ? "en" : "id";
};

export const detectResumeLanguage = (resume?: ResumeProfile): "id" | "en" => {
  const corpus = collectResumeProseCorpus(resume);
  const norm = normalizeForMatch(corpus);
  if (!norm) return "id";

  const idHits = INDONESIAN_MARKERS.filter((w) => containsTermBoundary(norm, w)).length;
  const enHits = ENGLISH_MARKERS.filter((w) => containsTermBoundary(norm, w)).length;
  return enHits > idHits ? "en" : "id";
};

export const resolveCvLanguage = (
  preference: CvLanguage = "auto",
  _detectedJobLang?: DetectedLanguage,
  resume?: ResumeProfile
): "id" | "en" => {
  if (preference === "id") return "id";
  if (preference === "en") return "en";
  return detectResumeLanguage(resume);
};

const normalizeEndDate = (rawEnd: string | undefined, isCurrent: boolean, presentLabel: string): string => {
  const clean = (rawEnd ?? "").trim();
  if (isCurrent || /^(present|sekarang|saat ini)$/i.test(clean)) return presentLabel;
  return clean;
};

const buildExperienceEntries = (resume: ResumeProfile, labels: DocLabels): ResumeEntry[] =>
  (resume.workExperience ?? [])
    .map((item): ResumeEntry | null => {
      let roleLabel = (item.role ?? "").trim();
      if (roleLabel && item.type === "internship" && !/intern|magang|msib|pkl/i.test(roleLabel)) {
        roleLabel = `${roleLabel} (${labels.internTag})`;
      } else if (roleLabel && item.type === "freelance" && !/freelance|lepas/i.test(roleLabel)) {
        roleLabel = `${roleLabel} (${labels.freelanceTag})`;
      } else if (roleLabel && item.type === "parttime" && !/part[- ]?time|paruh waktu/i.test(roleLabel)) {
        roleLabel = `${roleLabel} (${labels.parttimeTag})`;
      }

      const companyWithLoc = compact([item.company?.trim(), item.location?.trim()]).join(", ");
      const title = compact([roleLabel, companyWithLoc]).join(" | ");
      const titlePrimary = roleLabel || companyWithLoc;
      const titleSecondary = roleLabel && companyWithLoc ? companyWithLoc : "";
      const bullets = (item.bulletPoints ?? []).map((bullet) => bullet.trim()).filter(Boolean);

      // Cegah elemen yatim: jika judul posisi/perusahaan dan poin semuanya kosong, abaikan seluruh entri
      if (!title && !bullets.length) return null;

      const start = (item.startDate ?? "").trim();
      const end = normalizeEndDate(item.endDate, Boolean(item.isCurrent), labels.present);
      const meta = compact([start, end]).join(" - ");

      return { title, titlePrimary, titleSecondary, meta, note: "", notes: [], bullets };
    })
    .filter((entry): entry is ResumeEntry => entry !== null);

const buildEducationEntries = (
  resume: ResumeProfile,
  labels: DocLabels,
  template: CvTemplate
): ResumeEntry[] =>
  (resume.education ?? [])
    .map((item): ResumeEntry | null => {
      const separator = template === "compact_centered" ? ", " : " - ";
      const degreePart = compact([item.degree?.trim(), item.fieldOfStudy?.trim()]).join(separator);
      const instPart = (item.institution ?? "").trim();
      const title = compact([degreePart, instPart]).join(" | ");
      const titlePrimary = degreePart || instPart;
      const titleSecondary = degreePart && instPart ? instPart : "";
      const meta = (item.graduationDate ?? "").trim();
      const notes: string[] = [];

      if (item.gpa?.trim()) notes.push(`${labels.gpa}: ${item.gpa.trim()}`);
      if (item.thesisTitle?.trim()) notes.push(`${labels.thesis}: ${item.thesisTitle.trim()}`);
      if (item.relevantCoursework?.length) {
        const cleanCourses = item.relevantCoursework.map((c) => c.trim()).filter(Boolean);
        if (cleanCourses.length) notes.push(`${labels.coursework}: ${cleanCourses.join(", ")}`);
      }
      if (item.achievements?.trim()) notes.push(`${labels.achievements}: ${item.achievements.trim()}`);

      if (!title && !meta && !notes.length) return null;
      return {
        title,
        titlePrimary,
        titleSecondary,
        meta,
        note: notes[0] ?? "",
        notes,
        bullets: []
      };
    })
    .filter((entry): entry is ResumeEntry => entry !== null);

const buildProjectEntries = (resume: ResumeProfile, labels: DocLabels): ResumeEntry[] =>
  (resume.projects ?? [])
    .map((item): ResumeEntry | null => {
      const nameAndContext = compact([item.name?.trim(), item.context?.trim()]).join(" - ");
      const rolePart = (item.role ?? "").trim();
      const title = compact([nameAndContext, rolePart]).join(" | ");
      const titlePrimary = nameAndContext || rolePart;
      const titleSecondary = nameAndContext && rolePart ? rolePart : "";
      const meta = (item.period ?? "").trim();
      const bullets = (item.bulletPoints ?? []).map((b) => b.trim()).filter(Boolean);
      const notes: string[] = [];

      const techs = (item.technologies ?? []).map((t) => t.trim()).filter(Boolean);
      if (techs.length) notes.push(`${labels.techStack}: ${techs.join(", ")}`);
      if (item.url?.trim()) {
        const cleanUrl = item.url.trim().replace(/^https?:\/\//i, "").replace(/^www\./i, "");
        notes.push(`${labels.link}: ${cleanUrl}`);
      }

      if (!title && !bullets.length && !notes.length) return null;
      return { title, titlePrimary, titleSecondary, meta, note: notes[0] ?? "", notes, bullets };
    })
    .filter((entry): entry is ResumeEntry => entry !== null);

const buildOrganizationEntries = (resume: ResumeProfile, labels: DocLabels): ResumeEntry[] =>
  (resume.organizations ?? [])
    .map((item): ResumeEntry | null => {
      const rolePart = (item.role ?? "").trim();
      const orgPart = (item.organization ?? "").trim();
      const title = compact([rolePart, orgPart]).join(" | ");
      const titlePrimary = rolePart || orgPart;
      const titleSecondary = rolePart && orgPart ? orgPart : "";
      const resolved = resolveOrganizationDates(item);
      const start = resolved.startDate.trim();
      const end = normalizeEndDate(resolved.endDate, resolved.isCurrent, labels.present);
      const meta = compact([start, end]).join(" - ") || (item.period ?? "").trim();
      const bullets = (item.bulletPoints ?? []).map((b) => b.trim()).filter(Boolean);

      if (!title && !bullets.length) return null;
      return { title, titlePrimary, titleSecondary, meta, note: "", notes: [], bullets };
    })
    .filter((entry): entry is ResumeEntry => entry !== null);

const buildCertificationParagraphs = (resume: ResumeProfile, template: CvTemplate): string[] => {
  const cleanItems = (resume.certificationItems ?? [])
    .map((item) => ({
      name: (item.name ?? "").trim(),
      issuer: (item.issuer ?? "").trim(),
      year: (item.year ?? "").trim()
    }))
    .filter((item) => item.name);

  const legacy = (resume.certifications ?? []).map((c) => c.trim()).filter(Boolean);

  if (template === "compact_centered" && cleanItems.length > 0) {
    const grouped = new Map<string, { issuer: string; labels: string[] }>();
    const standalone: string[] = [];

    for (const item of cleanItems) {
      const label = item.year ? `${item.name} (${item.year})` : item.name;
      if (item.issuer) {
        const key = item.issuer.toLowerCase();
        const existing = grouped.get(key);
        if (existing) {
          existing.labels.push(label);
        } else {
          grouped.set(key, { issuer: item.issuer, labels: [label] });
        }
      } else {
        standalone.push(label);
      }
    }

    const lines: string[] = [];
    for (const group of grouped.values()) {
      if (group.labels.length >= 2) {
        lines.push(`${group.issuer}: ${group.labels.join("; ")}`);
      } else {
        const singleItem = cleanItems.find(
          (it) => it.issuer.toLowerCase() === group.issuer.toLowerCase()
        );
        if (singleItem) {
          const suffix = compact([singleItem.issuer, singleItem.year]).join(", ");
          lines.push(suffix ? `${singleItem.name} (${suffix})` : singleItem.name);
        }
      }
    }
    lines.push(...standalone, ...legacy);
    return lines;
  }

  const structured = cleanItems.map((item) => {
    const suffix = compact([item.issuer, item.year]).join(", ");
    return suffix ? `${item.name} (${suffix})` : item.name;
  });

  return [...structured, ...legacy];
};

const buildSkillsParagraphs = (resume: ResumeProfile, labels: DocLabels): string[] => {
  const validGroups = (resume.skills?.groups ?? [])
    .map((group) => ({
      category: (group.category ?? "").trim(),
      items: (group.items ?? []).map((item) => item.trim()).filter(Boolean)
    }))
    .filter((group) => group.items.length > 0);

  if (validGroups.length > 0) {
    return validGroups.map((group) =>
      group.category ? `${group.category}: ${group.items.join(", ")}` : group.items.join(", ")
    );
  }

  const paragraphs: string[] = [];
  const hard = (resume.skills?.hardSkills ?? []).map((s) => s.trim()).filter(Boolean);
  const tools = (resume.skills?.tools ?? []).map((s) => s.trim()).filter(Boolean);
  const soft = (resume.skills?.softSkills ?? []).map((s) => s.trim()).filter(Boolean);

  const allRaw = [...hard, ...tools, ...soft];
  const hasPrefixes = allRaw.some((item) => item.includes(":"));

  if (hasPrefixes) {
    allRaw.forEach((item) => {
      if (item) paragraphs.push(item);
    });
    return paragraphs;
  }

  if (hard.length) paragraphs.push(`${labels.hardSkills}: ${hard.join(", ")}`);
  if (tools.length) paragraphs.push(`${labels.tools}: ${tools.join(", ")}`);
  if (soft.length) paragraphs.push(`${labels.softSkills}: ${soft.join(", ")}`);

  return paragraphs;
};

const SECTION_ORDER: Record<ResumeProfile["experienceLevel"], SectionKey[]> = {
  fresh_graduate: [
    "summary",
    "education",
    "experience",
    "projects",
    "organizations",
    "certifications",
    "skills"
  ],
  early_career: [
    "summary",
    "experience",
    "projects",
    "organizations",
    "education",
    "skills",
    "certifications"
  ],
  experienced: [
    "summary",
    "experience",
    "skills",
    "education",
    "projects",
    "organizations",
    "certifications"
  ]
};

export const templateSupportsPhoto = (template: CvTemplate): boolean => template === "modern_corporate";

export const getRecommendedMaxPages = (
  template: CvTemplate,
  experienceLevel: ResumeProfile["experienceLevel"] = "fresh_graduate"
): number => (template === "modern_corporate" ? 2 : experienceLevel === "experienced" ? 2 : 1);

export type ResumeBuildOptions = {
  template?: CvTemplate;
  translateContent?: boolean;
  translatedOverride?: ResumeProfile | null;
};

export const buildResumeDocument = (
  resume: ResumeProfile,
  language: "id" | "en" = "id",
  options?: ResumeBuildOptions
): ResumeDocument => {
  const template: CvTemplate = options?.template ?? "compact_centered";
  const effectiveResume =
    options?.translateContent !== false
      ? options?.translatedOverride ?? translateProfileDeterministic(resume, language)
      : resume;

  const labels = DOC_LABELS[language];
  const sectionMap = new Map<SectionKey, ResumeSection>();

  const summary = (effectiveResume.summary || "").trim();
  if (summary) {
    sectionMap.set("summary", {
      sectionKey: "summary",
      heading: labels.summary,
      paragraphs: [summary],
      entries: []
    });
  }

  const education = buildEducationEntries(effectiveResume, labels, template);
  if (education.length) {
    sectionMap.set("education", {
      sectionKey: "education",
      heading: labels.education,
      paragraphs: [],
      entries: education
    });
  }

  const experience = buildExperienceEntries(effectiveResume, labels);
  if (experience.length) {
    sectionMap.set("experience", {
      sectionKey: "experience",
      heading: labels.experience,
      paragraphs: [],
      entries: experience
    });
  }

  const projects = buildProjectEntries(effectiveResume, labels);
  if (projects.length) {
    sectionMap.set("projects", {
      sectionKey: "projects",
      heading: labels.projects,
      paragraphs: [],
      entries: projects
    });
  }

  const organizations = buildOrganizationEntries(effectiveResume, labels);
  if (organizations.length) {
    sectionMap.set("organizations", {
      sectionKey: "organizations",
      heading: labels.organizations,
      paragraphs: [],
      entries: organizations
    });
  }

  const certParagraphs = buildCertificationParagraphs(effectiveResume, template);
  if (certParagraphs.length) {
    sectionMap.set("certifications", {
      sectionKey: "certifications",
      heading: template === "compact_centered" ? labels.certificationsCompact : labels.certifications,
      paragraphs: certParagraphs,
      entries: []
    });
  }

  const skillParagraphs = buildSkillsParagraphs(effectiveResume, labels);
  if (skillParagraphs.length) {
    sectionMap.set("skills", {
      sectionKey: "skills",
      heading: labels.skills,
      paragraphs: skillParagraphs,
      entries: []
    });
  }

  const order = SECTION_ORDER[effectiveResume.experienceLevel ?? "fresh_graduate"];
  const sections: ResumeSection[] = [];
  for (const key of order) {
    const sec = sectionMap.get(key);
    if (sec) sections.push(sec);
  }

  const liveContact = resume.contact;
  const name = (liveContact?.fullName || "").trim();
  const headline = (effectiveResume.contact?.headline || liveContact?.headline || "").trim();

  const cleanLinkedin = (liveContact?.linkedinUrl || "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "");
  const cleanPortfolio = (liveContact?.portfolioUrl || "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "");

  const contact = compact([
    (liveContact?.location || "").trim(),
    (liveContact?.email || "").trim(),
    (liveContact?.phone || "").trim(),
    cleanLinkedin,
    cleanPortfolio
  ]).join(" | ");

  const photoDataUrl =
    templateSupportsPhoto(template) && liveContact?.showPhoto && liveContact?.photoDataUrl
      ? liveContact.photoDataUrl
      : "";

  return {
    language,
    template,
    name,
    headline,
    contact,
    photoDataUrl,
    sections,
    isEmpty: !name && !headline && !contact && !sections.length
  };
};

export type A4PageEstimate = {
  estimatedPages: number;
  lineEstimate: number;
  linesPerPage: number;
  fillPercent: number;
  overflowLines: number;
};

export const estimateA4Pages = (doc: ResumeDocument): A4PageEstimate => {
  const isCompact = doc.template === "compact_centered";
  const isExecutive = doc.template === "executive_left";
  const isCorporate = doc.template === "modern_corporate";
  const charsPerLine = isCompact ? 112 : isExecutive ? 90 : isCorporate ? 92 : 94;
  const headingWeight = isCompact ? 1.5 : isExecutive ? 2.2 : 2.1;
  const entryHeaderWeight = isCompact ? 1.25 : isExecutive ? 2.2 : isCorporate ? 1.6 : 1.5;
  const linesPerPage = isCompact ? 70 : isExecutive ? 50 : isCorporate ? 52 : 54;

  if (doc.isEmpty) {
    return {
      estimatedPages: 1,
      lineEstimate: 0,
      linesPerPage,
      fillPercent: 0,
      overflowLines: 0
    };
  }

  let lines = 0;
  if (doc.name) lines += isCompact ? 1.7 : 2;
  if (doc.headline) lines += 1;
  if (doc.contact) lines += Math.max(1, Math.ceil(doc.contact.length / (charsPerLine + 4)));
  if (doc.photoDataUrl) lines += 1.5;

  for (const section of doc.sections) {
    lines += headingWeight;
    for (const p of section.paragraphs) {
      lines += Math.max(1, Math.ceil(p.length / charsPerLine));
    }
    for (const entry of section.entries) {
      lines += entryHeaderWeight;
      for (const note of entry.notes) {
        lines += Math.max(1, Math.ceil(note.length / charsPerLine));
      }
      for (const bullet of entry.bullets) {
        lines += Math.max(1, Math.ceil(bullet.length / (charsPerLine - 6)));
      }
    }
  }

  const lineEstimate = Math.round(lines);
  const estimatedPages = Math.max(1, Math.ceil(lineEstimate / linesPerPage));
  const fillPercent = Math.round((lineEstimate / linesPerPage) * 100);
  const overflowLines = Math.max(0, lineEstimate - linesPerPage);
  return { estimatedPages, lineEstimate, linesPerPage, fillPercent, overflowLines };
};

export const getMissingParts = (resume: ResumeProfile): string[] => {
  const missing: string[] = [];

  if (!resume.contact?.fullName?.trim()) missing.push("nama lengkap");
  if (!resume.contact?.email?.trim()) missing.push("email");
  if (!resume.summary?.trim()) missing.push("ringkasan profil");

  const hasEducation = (resume.education || []).some(
    (item) => item.institution?.trim() || item.degree?.trim() || item.fieldOfStudy?.trim()
  );
  if (!hasEducation) missing.push("pendidikan");

  const hasWork = (resume.workExperience || []).some(
    (item) => item.role?.trim() || item.company?.trim() || item.bulletPoints?.some((b) => b?.trim())
  );
  const hasProject = (resume.projects || []).some(
    (item) => item.name?.trim() || item.bulletPoints?.some((b) => b?.trim())
  );
  const hasOrg = (resume.organizations || []).some(
    (item) => item.organization?.trim() || item.role?.trim() || item.bulletPoints?.some((b) => b?.trim())
  );

  if (resume.experienceLevel === "fresh_graduate") {
    if (!hasWork && !hasProject && !hasOrg) {
      missing.push("proyek, magang, atau organisasi");
    }
  } else if (!hasWork) {
    missing.push("pengalaman kerja");
  }

  const hasFlatSkills = [
    ...(resume.skills?.hardSkills || []),
    ...(resume.skills?.tools || []),
    ...(resume.skills?.softSkills || [])
  ].some((skill) => skill?.trim());

  const hasGroupSkills = (resume.skills?.groups || []).some((group) =>
    (group.items || []).some((item) => item?.trim())
  );

  if (!hasFlatSkills && !hasGroupSkills) missing.push("keahlian");

  return missing;
};
