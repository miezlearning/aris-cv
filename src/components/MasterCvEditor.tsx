"use client";

import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AddressBook,
  ArrowDown,
  ArrowUp,
  Briefcase,
  Camera,
  CaretDown,
  Certificate,
  CodeBlock,
  GraduationCap,
  Lightbulb,
  Medal,
  NotePencil,
  Plus,
  SortDescending,
  Student,
  Trash,
  TrendUp,
  UserCircle,
  UsersThree,
  WarningCircle,
  Wrench
} from "@phosphor-icons/react";
import { KumoTabs, type TabItem } from "@/components/KumoTabs";
import { Button, Field, SectionCard, SelectInput, TextArea, TextInput } from "@/components/ui";
import { FRESH_GRAD_XYZ_EXAMPLES } from "@/lib/analyzer";
import {
  isCertificationsChronological,
  isEducationChronological,
  isOrganizationsChronological,
  isProjectsChronological,
  isWorkExperienceChronological,
  resolveOrganizationDates
} from "@/lib/chronology";
import {
  cleanProfileUrl,
  countWords,
  getBulletHygieneWarnings,
  hasFirstPersonPronoun,
  hasInvertedOrganizationDateRange,
  hasInvertedWorkDateRange,
  hasMessyUrl,
  hasUnfilledPlaceholder,
  isValidEmailFormat
} from "@/lib/ats/hygiene";
import { processProfilePhotoFile } from "@/lib/photo-utils";
import { useCvStore, type MasterTab } from "@/lib/store";
import { splitList } from "@/lib/text";
import type { ExperienceLevel, WorkType } from "@/types/resume";

const EXPERIENCE_LEVEL_OPTIONS: Array<{
  value: ExperienceLevel;
  title: string;
  desc: string;
  tint: string;
  icon: ReactNode;
}> = [
  {
    value: "fresh_graduate",
    title: "Fresh Graduate",
    desc: "Pendidikan, Proyek, & Magang tampil di atas.",
    tint: "bg-[#DFF5DA] text-[#144C32]",
    icon: <Student size={18} weight="duotone" aria-hidden="true" />
  },
  {
    value: "early_career",
    title: "Pengalaman 0-2 Tahun",
    desc: "Magang & Kerja tampil di atas, diikuti Proyek.",
    tint: "bg-[#D6F3FA] text-[#124959]",
    icon: <TrendUp size={18} weight="duotone" aria-hidden="true" />
  },
  {
    value: "experienced",
    title: "Berpengalaman (2+ Tahun)",
    desc: "Riwayat Kerja & Keahlian tampil paling atas.",
    tint: "bg-[#FFF0A8] text-[#4A3A2E]",
    icon: <Medal size={18} weight="duotone" aria-hidden="true" />
  }
];

const CommaListArea = ({
  values,
  onChangeValues,
  placeholder,
  rows = 3
}: {
  values: string[];
  onChangeValues: (next: string[]) => void;
  placeholder: string;
  rows?: number;
}) => {
  const joined = values.join(", ");
  const [draft, setDraft] = useState(joined);

  useEffect(() => {
    const parsedDraft = splitList(draft).join(", ");
    if (parsedDraft !== joined) {
      setDraft(joined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joined]);

  return (
    <TextArea
      rows={rows}
      value={draft}
      onChange={(event) => {
        const nextDraft = event.target.value;
        setDraft(nextDraft);
        onChangeValues(splitList(nextDraft));
      }}
      placeholder={placeholder}
    />
  );
};

const XyzGuideToggle = () => {
  const [open, setOpen] = useState(false);

  return (
    <div className="rounded-xl border border-[#DFC25A] bg-[#FFF8DF] p-3.5 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <span
            aria-hidden="true"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-[#DFC25A] bg-[#FFF0A8] text-[#4A3A2E]"
          >
            <Lightbulb size={17} weight="duotone" />
          </span>
          <div>
            <p className="text-xs sm:text-sm font-bold text-[#251813]">
              Tips menulis poin yang kuat
            </p>
            <p className="text-xs text-[#4E3E36] mt-0.5">
              Kata kerja aktif + tugas + alat/hasil terukur (jika ada datanya).
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          className="inline-flex items-center gap-1.5 min-h-[44px] rounded-xl border border-[#251813]/30 bg-white px-3 py-1.5 text-xs font-bold text-[#251813] hover:bg-[#FFF0A8] transition-colors"
        >
          <span>{open ? "Sembunyikan Contoh" : "Lihat Contoh Penulisan"}</span>
          <CaretDown
            size={14}
            weight="bold"
            className={`transition-transform duration-200 ${open ? "rotate-180" : ""}`}
            aria-hidden="true"
          />
        </button>
      </div>

      <AnimatePresence initial={false}>
        {open ? (
          <motion.div
            key="xyz-guide-list"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <div className="mt-3 grid gap-3 border-t border-[#DFC25A]/60 pt-3 sm:grid-cols-2">
              {FRESH_GRAD_XYZ_EXAMPLES.map((ex) => (
                <div key={ex.category} className="rounded-xl border border-[#D9CEBC] bg-white p-3 text-xs grid gap-1.5">
                  <p className="font-bold text-[#144C32]">{ex.category}</p>
                  <p className="text-[#7B1F14]">
                    <span className="font-bold">Kurang kuat:</span> {ex.weak}
                  </p>
                  <p className="text-[#251813] leading-relaxed">
                    <span className="font-bold text-[#144C32]">Lebih kuat:</span> {ex.strong}
                  </p>
                  <p className="text-[#59483F] italic">{ex.formulaNote}</p>
                </div>
              ))}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
};

const EntryOrderControls = ({
  index,
  total,
  itemLabel,
  onMoveUp,
  onMoveDown
}: {
  index: number;
  total: number;
  itemLabel: string;
  onMoveUp: () => void;
  onMoveDown: () => void;
}) => {
  if (total <= 1) return null;

  return (
    <div className="inline-flex items-center gap-1" role="group" aria-label={`Atur urutan ${itemLabel}`}>
      <button
        type="button"
        onClick={onMoveUp}
        disabled={index === 0}
        title={`Geser ${itemLabel} ke atas`}
        aria-label={`Geser ${itemLabel} ke atas`}
        className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] rounded-xl border border-[#C2B49E] bg-white text-[#251813] hover:bg-[#FFF8DF] active:scale-[0.98] transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F6B57]"
      >
        <ArrowUp size={15} weight="bold" aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={onMoveDown}
        disabled={index === total - 1}
        title={`Geser ${itemLabel} ke bawah`}
        aria-label={`Geser ${itemLabel} ke bawah`}
        className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] rounded-xl border border-[#C2B49E] bg-white text-[#251813] hover:bg-[#FFF8DF] active:scale-[0.98] transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F6B57]"
      >
        <ArrowDown size={15} weight="bold" aria-hidden="true" />
      </button>
    </div>
  );
};

const ChronologyWarningBanner = ({
  sectionLabel,
  message,
  onSort
}: {
  sectionLabel: string;
  message: string;
  onSort: () => void;
}) => (
  <div
    role="status"
    className="rounded-xl border border-[#DFC25A] bg-[#FFF0A8] p-3.5 text-xs sm:text-sm text-[#251813] flex flex-wrap items-center justify-between gap-2.5"
  >
    <div className="flex items-start gap-2.5 min-w-0 flex-1">
      <WarningCircle size={18} weight="duotone" className="shrink-0 mt-0.5 text-[#4A3A2E]" aria-hidden="true" />
      <p className="leading-relaxed">
        <span className="font-bold">Urutan {sectionLabel} belum kronologis terbalik:</span> {message}
      </p>
    </div>
    <Button type="button" variant="secondary" onClick={onSort} className="gap-1.5 shrink-0">
      <SortDescending size={15} weight="bold" aria-hidden="true" />
      <span>Urutkan Terbaru di Atas</span>
    </Button>
  </div>
);

const BulletCountChip = ({ bullets, ideal }: { bullets: string[]; ideal: string }) => {
  const filledCount = bullets.filter((b) => b.trim()).length;
  return (
    <span className="rounded-md border border-[#D9CEBC] bg-[#FAF5E8] px-2 py-0.5 text-[11px] font-bold text-[#4E3E36]">
      {filledCount} poin (Ideal: {ideal})
    </span>
  );
};

const BulletHygieneHints = ({ bullet }: { bullet: string }) => {
  const warnings = getBulletHygieneWarnings(bullet);
  if (warnings.length === 0) return null;

  return (
    <div className="mt-1.5 grid gap-1" role="status">
      {warnings.map((msg) => {
        const isPlaceholder = msg.includes("placeholder");
        return (
          <p
            key={msg}
            className={`text-xs leading-snug font-medium ${
              isPlaceholder ? "text-[#7B1F14] font-semibold" : "text-[#4A3A2E]"
            }`}
          >
            {msg}
          </p>
        );
      })}
    </div>
  );
};

export const MasterCvEditor = () => {
  const activeTab = useCvStore((state) => state.activeMasterTab);
  const setActiveTab = useCvStore((state) => state.setActiveMasterTab);
  const resume = useCvStore((state) => state.resumeProfile);
  const cvTemplate = useCvStore((state) => state.cvTemplate);
  const setCvTemplate = useCvStore((state) => state.setCvTemplate);
  const setExperienceLevel = useCvStore((state) => state.setExperienceLevel);
  const updateContact = useCvStore((state) => state.updateContact);
  const setContactPhoto = useCvStore((state) => state.setContactPhoto);
  const setShowPhoto = useCvStore((state) => state.setShowPhoto);
  const updateSummary = useCvStore((state) => state.updateSummary);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState("");

  const handlePhotoFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setPhotoBusy(true);
    setPhotoError("");
    try {
      const dataUrl = await processProfilePhotoFile(file);
      setContactPhoto(dataUrl, true);
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : "Gagal memproses foto profil.");
    } finally {
      setPhotoBusy(false);
      if (photoInputRef.current) photoInputRef.current.value = "";
    }
  };

  const addExperience = useCvStore((state) => state.addExperience);
  const updateExperience = useCvStore((state) => state.updateExperience);
  const removeExperience = useCvStore((state) => state.removeExperience);
  const moveExperience = useCvStore((state) => state.moveExperience);
  const sortExperiencesChronologically = useCvStore((state) => state.sortExperiencesChronologically);
  const updateBullet = useCvStore((state) => state.updateBullet);
  const addBullet = useCvStore((state) => state.addBullet);
  const removeBullet = useCvStore((state) => state.removeBullet);

  const addEducation = useCvStore((state) => state.addEducation);
  const updateEducation = useCvStore((state) => state.updateEducation);
  const removeEducation = useCvStore((state) => state.removeEducation);
  const moveEducation = useCvStore((state) => state.moveEducation);
  const sortEducationChronologically = useCvStore((state) => state.sortEducationChronologically);

  const addProject = useCvStore((state) => state.addProject);
  const updateProject = useCvStore((state) => state.updateProject);
  const removeProject = useCvStore((state) => state.removeProject);
  const moveProject = useCvStore((state) => state.moveProject);
  const sortProjectsChronologically = useCvStore((state) => state.sortProjectsChronologically);
  const addProjectBullet = useCvStore((state) => state.addProjectBullet);
  const updateProjectBullet = useCvStore((state) => state.updateProjectBullet);
  const removeProjectBullet = useCvStore((state) => state.removeProjectBullet);

  const addOrganization = useCvStore((state) => state.addOrganization);
  const updateOrganization = useCvStore((state) => state.updateOrganization);
  const removeOrganization = useCvStore((state) => state.removeOrganization);
  const moveOrganization = useCvStore((state) => state.moveOrganization);
  const sortOrganizationsChronologically = useCvStore((state) => state.sortOrganizationsChronologically);
  const addOrganizationBullet = useCvStore((state) => state.addOrganizationBullet);
  const updateOrganizationBullet = useCvStore((state) => state.updateOrganizationBullet);
  const removeOrganizationBullet = useCvStore((state) => state.removeOrganizationBullet);

  const addCertification = useCvStore((state) => state.addCertification);
  const updateCertification = useCvStore((state) => state.updateCertification);
  const removeCertification = useCvStore((state) => state.removeCertification);
  const moveCertification = useCvStore((state) => state.moveCertification);
  const sortCertificationsChronologically = useCvStore((state) => state.sortCertificationsChronologically);

  const updateSkills = useCvStore((state) => state.updateSkills);
  const addSkillGroup = useCvStore((state) => state.addSkillGroup);
  const updateSkillGroup = useCvStore((state) => state.updateSkillGroup);
  const removeSkillGroup = useCvStore((state) => state.removeSkillGroup);
  const setSkillGroups = useCvStore((state) => state.setSkillGroups);

  const skillGroups = resume.skills.groups ?? [];
  const hasCustomGroups = skillGroups.length > 0;
  const [skillMode, setSkillMode] = useState<"standard" | "grouped">(hasCustomGroups ? "grouped" : "standard");

  useEffect(() => {
    if (skillGroups.length > 0) {
      setSkillMode("grouped");
    }
  }, [skillGroups.length]);

  const handleEnableGroupedMode = () => {
    if (skillGroups.length === 0) {
      const seeded = [
        resume.skills.hardSkills.length
          ? { id: "grp-seed-1", category: "Keahlian Teknis", items: [...resume.skills.hardSkills] }
          : null,
        resume.skills.tools.length
          ? { id: "grp-seed-2", category: "Alat & Framework", items: [...resume.skills.tools] }
          : null,
        resume.skills.softSkills.length
          ? { id: "grp-seed-3", category: "Kompetensi Lainnya", items: [...resume.skills.softSkills] }
          : null
      ].filter((g): g is { id: string; category: string; items: string[] } => g !== null);

      setSkillGroups(
        seeded.length ? seeded : [{ id: "grp-seed-1", category: "Programming", items: [] }]
      );
    }
    setSkillMode("grouped");
  };

  const handleSwitchToStandardMode = () => {
    if (skillGroups.length > 0) {
      setSkillGroups([]);
    }
    setSkillMode("standard");
  };

  const isFresh = resume.experienceLevel === "fresh_graduate";

  const hasContact = Boolean(resume.contact.fullName.trim() && resume.contact.email.trim() && resume.contact.phone.trim());
  const hasSummary = resume.summary.trim().length >= 30;
  const hasEducation = resume.education.some((e) => e.institution.trim() || e.degree.trim() || e.fieldOfStudy.trim());
  const hasProjects = resume.projects.some((p) => p.name.trim() || p.bulletPoints.some((b) => b.trim()));
  const hasWork = resume.workExperience.some((w) => w.company.trim() || w.role.trim() || w.bulletPoints.some((b) => b.trim()));
  const hasOrgs = resume.organizations.some((o) => o.organization.trim() || o.role.trim() || o.bulletPoints.some((b) => b.trim()));
  const hasCerts = resume.certificationItems.some((c) => c.name.trim());
  const groupedSkillsCount = skillGroups.reduce((sum, g) => sum + g.items.filter((i) => i.trim()).length, 0);
  const flatSkillsCount = resume.skills.hardSkills.length + resume.skills.tools.length + resume.skills.softSkills.length;
  const totalSkills = Math.max(flatSkillsCount, groupedSkillsCount);

  const baseTabs: Record<MasterTab, TabItem<MasterTab>> = {
    contact: {
      value: "contact",
      label: "Profil & Kontak",
      icon: <AddressBook size={15} weight="duotone" aria-hidden="true" />,
      done: hasContact
    },
    summary: {
      value: "summary",
      label: "Ringkasan",
      icon: <NotePencil size={15} weight="duotone" aria-hidden="true" />,
      done: hasSummary
    },
    education: {
      value: "education",
      label: "Pendidikan",
      icon: <GraduationCap size={15} weight="duotone" aria-hidden="true" />,
      done: hasEducation
    },
    projects: {
      value: "projects",
      label: "Proyek / Skripsi",
      icon: <CodeBlock size={15} weight="duotone" aria-hidden="true" />,
      done: hasProjects,
      badge: resume.projects.length || undefined
    },
    experience: {
      value: "experience",
      label: isFresh ? "Magang / Kerja" : "Pengalaman Kerja",
      icon: <Briefcase size={15} weight="duotone" aria-hidden="true" />,
      done: hasWork,
      badge: resume.workExperience.length || undefined
    },
    organizations: {
      value: "organizations",
      label: "Organisasi",
      icon: <UsersThree size={15} weight="duotone" aria-hidden="true" />,
      done: hasOrgs,
      badge: resume.organizations.length || undefined
    },
    certifications: {
      value: "certifications",
      label: "Sertifikasi",
      icon: <Certificate size={15} weight="duotone" aria-hidden="true" />,
      done: hasCerts,
      badge: resume.certificationItems.length || undefined
    },
    skills: {
      value: "skills",
      label: "Keahlian",
      icon: <Wrench size={15} weight="duotone" aria-hidden="true" />,
      done: totalSkills >= 3,
      badge: totalSkills || undefined
    }
  };

  const tabOrder: MasterTab[] =
    resume.experienceLevel === "fresh_graduate"
      ? ["contact", "summary", "education", "projects", "experience", "organizations", "certifications", "skills"]
      : resume.experienceLevel === "early_career"
      ? ["contact", "summary", "experience", "projects", "organizations", "education", "skills", "certifications"]
      : ["contact", "summary", "experience", "skills", "education", "projects", "organizations", "certifications"];

  const orderedTabs = tabOrder.map((key) => baseTabs[key]);

  return (
    <div className="min-w-0 grid gap-5">
      {/* Pilihan Mode Profil Pengalaman */}
      <div className="surface-card p-4 sm:p-5">
        <div className="mb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
          <p className="text-sm font-bold text-[#251813]">Urutan CV sesuai pengalaman</p>
          <p className="text-xs text-[#59483F]">Mengatur posisi bagian terkuat di CV.</p>
        </div>
        <div className="grid gap-2.5 sm:grid-cols-3" role="radiogroup" aria-label="Pilih tingkat pengalaman">
          {EXPERIENCE_LEVEL_OPTIONS.map((opt) => {
            const active = resume.experienceLevel === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setExperienceLevel(opt.value)}
                className={`text-left rounded-xl p-3.5 transition-all cursor-pointer min-h-[44px] ${
                  active
                    ? "border-2 border-[#251813] bg-[#FFF8DF] shadow-[2px_3px_0_rgba(37,24,19,0.14)]"
                    : "border border-[#D9CEBC] bg-white hover:border-[#251813]/40"
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className={`grid h-8 w-8 place-items-center rounded-lg border border-[#251813]/20 ${opt.tint}`}>
                    {opt.icon}
                  </span>
                  <span
                    className={`h-3.5 w-3.5 shrink-0 rounded-full border-2 ${
                      active ? "border-[#1F6B57] bg-[#1F6B57]" : "border-[#C2B49E] bg-white"
                    }`}
                  />
                </div>
                <span className="block text-xs sm:text-sm font-bold text-[#251813]">{opt.title}</span>
                <p className="mt-1 text-xs leading-relaxed text-[#4E3E36]">{opt.desc}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Sub-tab bagian CV */}
      <div className="surface-card p-3.5 sm:p-4">
        <p className="text-xs sm:text-sm font-bold text-[#251813] mb-2.5">Bagian CV:</p>
        <KumoTabs<MasterTab>
          tabs={orderedTabs}
          value={activeTab}
          onValueChange={setActiveTab}
          layoutId="master-editor-tabs-pill"
          ariaLabel="Pilihan bagian data CV"
        />
      </div>

      {/* Panel Tab Aktif */}
      <div key={activeTab} className="motion-panel min-w-0 grid gap-5">
        {activeTab === "contact" ? (
          <SectionCard
            title="Profil & Kontak"
            description="Tampil paling atas di dokumen CV."
            accent="butter"
            icon={<AddressBook size={20} weight="duotone" />}
          >
            <div className="grid gap-4 sm:grid-cols-2 items-start">
              <Field label="Nama lengkap">
                <TextInput
                  value={resume.contact.fullName}
                  onChange={(event) => updateContact("fullName", event.target.value)}
                  placeholder="Nadia Kusuma"
                />
              </Field>
              <Field label="Headline / Posisi target (opsional)">
                <TextInput
                  value={resume.contact.headline || ""}
                  onChange={(event) => updateContact("headline", event.target.value)}
                  placeholder="Lulusan Teknik Informatika | Web Developer"
                />
              </Field>
              <div className="grid gap-1.5">
                <Field label="Email aktif">
                  <TextInput
                    type="email"
                    value={resume.contact.email}
                    onChange={(event) => updateContact("email", event.target.value)}
                    placeholder="nama@email.com"
                  />
                </Field>
                {resume.contact.email.trim() && !isValidEmailFormat(resume.contact.email) ? (
                  <p className="text-xs font-semibold text-[#7B1F14]">
                    Format email belum valid (contoh: nama@email.com).
                  </p>
                ) : null}
              </div>
              <Field label="Nomor telepon / WhatsApp">
                <TextInput
                  value={resume.contact.phone}
                  onChange={(event) => updateContact("phone", event.target.value)}
                  placeholder="+62 812-xxxx-xxxx"
                />
              </Field>
              <Field label="Domisili">
                <TextInput
                  value={resume.contact.location}
                  onChange={(event) => updateContact("location", event.target.value)}
                  placeholder="Kota, Provinsi"
                />
              </Field>
              <div className="grid gap-1.5">
                <Field label="LinkedIn (opsional)">
                  <TextInput
                    value={resume.contact.linkedinUrl}
                    onChange={(event) => updateContact("linkedinUrl", event.target.value)}
                    placeholder="linkedin.com/in/username"
                  />
                </Field>
                {hasMessyUrl(resume.contact.linkedinUrl) ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#DFC25A] bg-[#FFF8DF] px-2.5 py-1.5 text-xs text-[#4A3A2E]">
                    <span>Hapus https://, www., atau parameter tracking agar rapi di CV.</span>
                    <button
                      type="button"
                      onClick={() => updateContact("linkedinUrl", cleanProfileUrl(resume.contact.linkedinUrl))}
                      className="min-h-[44px] rounded-lg border border-[#C2B49E] bg-white px-3 text-xs font-bold text-[#251813] hover:bg-[#FFF0A8] transition-colors cursor-pointer"
                    >
                      Rapikan URL
                    </button>
                  </div>
                ) : null}
              </div>
              <div className="grid gap-1.5 sm:col-span-2">
                <Field label="Portofolio / GitHub (opsional)">
                  <TextInput
                    value={resume.contact.portfolioUrl}
                    onChange={(event) => updateContact("portfolioUrl", event.target.value)}
                    placeholder="github.com/username"
                  />
                </Field>
                {hasMessyUrl(resume.contact.portfolioUrl) ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#DFC25A] bg-[#FFF8DF] px-2.5 py-1.5 text-xs text-[#4A3A2E]">
                    <span>Tautan lebih bersih untuk ATS tanpa https:// atau parameter URL.</span>
                    <button
                      type="button"
                      onClick={() => updateContact("portfolioUrl", cleanProfileUrl(resume.contact.portfolioUrl))}
                      className="min-h-[44px] rounded-lg border border-[#C2B49E] bg-white px-3 text-xs font-bold text-[#251813] hover:bg-[#FFF0A8] transition-colors cursor-pointer"
                    >
                      Rapikan URL
                    </button>
                  </div>
                ) : null}
              </div>

              {/* Pas Foto Profil (Opsional) */}
              <div className="sm:col-span-2 rounded-xl border border-[#D9CEBC] bg-[#FAF5E8] p-3.5 sm:p-4 grid gap-3">
                <div className="flex flex-col sm:flex-row sm:items-start gap-4">
                  <div className="shrink-0">
                    {resume.contact.photoDataUrl ? (
                      <div className="w-20 h-[106px] rounded-lg overflow-hidden border-2 border-[#251813] bg-white shadow-2xs">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={resume.contact.photoDataUrl}
                          alt="Pratinjau pas foto CV"
                          width={80}
                          height={106}
                          className="w-full h-full object-cover"
                        />
                      </div>
                    ) : (
                      <div className="w-20 h-[106px] rounded-lg border-2 border-dashed border-[#C2B49E] bg-white grid place-items-center text-center p-1.5 text-[#59483F]">
                        <div className="grid justify-items-center gap-1">
                          <UserCircle size={26} weight="duotone" aria-hidden="true" />
                          <span className="text-[10.5px] font-bold leading-tight">Tanpa foto</span>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1 grid gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-xs sm:text-sm font-bold text-[#251813]">
                          Pas Foto Profil (Opsional)
                        </p>
                        {resume.contact.photoDataUrl ? (
                          cvTemplate === "modern_corporate" ? (
                            <span
                              className={`rounded-md border px-2 py-0.5 text-[10.5px] font-bold ${
                                resume.contact.showPhoto
                                  ? "border-[#9FD499] bg-[#DFF5DA] text-[#144C32]"
                                  : "border-[#D9CEBC] bg-white text-[#59483F]"
                              }`}
                            >
                              {resume.contact.showPhoto ? "Aktif di ATS Korporat" : "Disembunyikan"}
                            </span>
                          ) : (
                            <span className="rounded-md border border-[#DFC25A] bg-[#FFF0A8] px-2 py-0.5 text-[10.5px] font-bold text-[#4A3A2E]">
                              Khusus ATS Korporat
                            </span>
                          )
                        ) : null}
                      </div>
                      <p className="text-xs text-[#4E3E36] leading-relaxed mt-0.5">
                        Otomatis dipotong ke rasio 3:4 dan disimpan lokal di perangkatmu. Tampil khusus saat gaya <strong className="font-bold text-[#251813]">ATS Korporat</strong> dipilih, sedangkan gaya ATS murni lainnya (Padat, Standar, Formal Serif) otomatis menyembunyikan foto.
                      </p>
                    </div>

                    <input
                      ref={photoInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handlePhotoFileChange}
                      className="sr-only"
                      id="profile-photo-upload-input"
                    />

                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={photoBusy}
                        onClick={() => photoInputRef.current?.click()}
                        className="min-h-[44px] text-xs gap-1.5"
                      >
                        <Camera size={15} weight="duotone" aria-hidden="true" />
                        <span>
                          {photoBusy
                            ? "Memproses foto..."
                            : resume.contact.photoDataUrl
                            ? "Ganti Pas Foto"
                            : "Unggah Pas Foto"}
                        </span>
                      </Button>

                      {resume.contact.photoDataUrl ? (
                        <Button
                          type="button"
                          variant="danger"
                          onClick={() => {
                            setContactPhoto("", false);
                            setPhotoError("");
                          }}
                          className="min-h-[44px] text-xs gap-1.5"
                        >
                          <Trash size={14} weight="duotone" aria-hidden="true" />
                          <span>Hapus Foto</span>
                        </Button>
                      ) : null}
                    </div>

                    {resume.contact.photoDataUrl && cvTemplate !== "modern_corporate" ? (
                      <div className="rounded-xl border border-[#DFC25A] bg-[#FFF8DF] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#4A3A2E]">
                        <span className="leading-snug font-semibold">
                          Pas foto tersimpan, namun hanya tampil saat gaya ATS Korporat dipilih.
                        </span>
                        <button
                          type="button"
                          onClick={() => setCvTemplate("modern_corporate")}
                          className="min-h-[40px] rounded-lg border border-[#251813]/40 bg-white px-3 text-xs font-bold text-[#251813] hover:bg-[#FFF0A8] transition-colors cursor-pointer shrink-0"
                        >
                          Pakai Gaya ATS Korporat
                        </button>
                      </div>
                    ) : null}

                    {resume.contact.photoDataUrl ? (
                      <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#251813] cursor-pointer min-h-[44px] w-fit">
                        <input
                          type="checkbox"
                          checked={Boolean(resume.contact.showPhoto)}
                          onChange={(event) => setShowPhoto(event.target.checked)}
                          className="checkbox checkbox-sm border-[#251813]/40 checked:bg-[#1F6B57] checked:border-[#1F6B57]"
                        />
                        <span>
                          {cvTemplate === "modern_corporate"
                            ? "Tampilkan pas foto di kanan atas lembar CV"
                            : "Tampilkan pas foto saat memakai ATS Korporat"}
                        </span>
                      </label>
                    ) : null}

                    {photoError ? (
                      <p role="alert" className="text-xs font-semibold text-[#7B1F14]">
                        {photoError}
                      </p>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>
          </SectionCard>
        ) : null}

        {activeTab === "summary" ? (
          <SectionCard
            title="Ringkasan Profil"
            description="2-4 kalimat singkat tentang latar belakang, alat kerja, dan bidang yang dituju."
            accent="sky"
            icon={<NotePencil size={20} weight="duotone" />}
          >
            <div className="grid gap-3">
              <Field label="Ringkasan diri">
                <TextArea
                  rows={5}
                  value={resume.summary}
                  onChange={(event) => updateSummary(event.target.value)}
                  placeholder={
                    isFresh
                      ? "Lulusan S1 Teknik Informatika (IPK 3.74) dengan pengalaman proyek web dan magang IT Support. Terbiasa dengan React, SQL, dan jaringan lokal."
                      : "Staf Administrasi dengan pengalaman 3 tahun mengelola stok, arsip transaksi, dan laporan harian menggunakan Excel dan ERP."
                  }
                />
              </Field>
              {(() => {
                const words = countWords(resume.summary);
                const statusText =
                  words === 0
                    ? "Belum diisi"
                    : words < 20
                    ? "Terlalu singkat"
                    : words <= 85
                    ? "Panjang ideal"
                    : "Cukup panjang, coba ringkas";
                const statusTone =
                  words >= 20 && words <= 85
                    ? "border-[#9FD499] bg-[#DFF5DA] text-[#144C32]"
                    : words === 0
                    ? "border-[#D9CEBC] bg-[#FAF5E8] text-[#4E3E36]"
                    : "border-[#DFC25A] bg-[#FFF0A8] text-[#4A3A2E]";
                return (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-[#4E3E36] font-medium">
                      {words} kata (Ideal: 30-75 kata, 2-4 kalimat)
                    </span>
                    <span className={`rounded-md border px-2 py-0.5 font-bold ${statusTone}`}>
                      {statusText}
                    </span>
                  </div>
                );
              })()}
              {hasUnfilledPlaceholder(resume.summary) ? (
                <p className="text-xs font-semibold text-[#7B1F14]">
                  Masih ada placeholder [...] yang belum diisi di ringkasan profil.
                </p>
              ) : null}
              {hasFirstPersonPronoun(resume.summary) ? (
                <p className="text-xs font-medium text-[#4A3A2E]">
                  Tips ATS: Hindari kata ganti orang pertama (Saya/Aku/I). Awali langsung dengan posisi atau latar belakangmu.
                </p>
              ) : null}
            </div>
          </SectionCard>
        ) : null}

        {activeTab === "education" ? (
          <SectionCard
            title="Pendidikan"
            description={
              isFresh
                ? "Cantumkan IPK, tugas akhir, atau mata kuliah yang relevan. Jika lebih dari satu, taruh jenjang terbaru di atas."
                : "Tuliskan riwayat pendidikan terakhirmu (jenjang paling baru di atas)."
            }
            accent="sage"
            icon={<GraduationCap size={20} weight="duotone" />}
            actions={
              <>
                {resume.education.length >= 2 ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={sortEducationChronologically}
                    className="gap-1.5"
                  >
                    <SortDescending size={15} weight="bold" aria-hidden="true" />
                    <span>Urutkan Terbaru</span>
                  </Button>
                ) : null}
                <Button type="button" variant="secondary" onClick={addEducation} className="gap-1.5">
                  <Plus size={15} weight="bold" aria-hidden="true" />
                  <span>Tambah Pendidikan</span>
                </Button>
              </>
            }
          >
            <div className="grid gap-5">
              {resume.education.length >= 2 && !isEducationChronological(resume.education) ? (
                <ChronologyWarningBanner
                  sectionLabel="pendidikan"
                  message="Jenjang atau tahun lulus terbaru sebaiknya ditaruh paling atas agar perekrut langsung melihat pendidikan terakhirmu."
                  onSort={sortEducationChronologically}
                />
              ) : null}
              {resume.education.map((education, eduIndex) => (
                <div key={education.id} className="rounded-xl border border-[#D9CEBC] bg-white p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-4 border-b border-[#D9CEBC] pb-2.5">
                    <span className="text-xs font-bold uppercase tracking-wider text-[#59483F]">
                      Pendidikan #{eduIndex + 1}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <EntryOrderControls
                        index={eduIndex}
                        total={resume.education.length}
                        itemLabel={`Pendidikan #${eduIndex + 1}`}
                        onMoveUp={() => moveEducation(education.id, "up")}
                        onMoveDown={() => moveEducation(education.id, "down")}
                      />
                      {resume.education.length > 1 ? (
                        <button
                          type="button"
                          onClick={() => removeEducation(education.id)}
                          className="inline-flex items-center gap-1 min-h-[44px] px-2.5 text-xs font-bold text-[#7B1F14] hover:underline cursor-pointer"
                        >
                          <Trash size={14} weight="duotone" aria-hidden="true" />
                          <span>Hapus</span>
                        </button>
                      ) : null}
                    </div>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2 items-start">
                    <Field label="Universitas / Sekolah">
                      <TextInput
                        value={education.institution}
                        onChange={(event) => updateEducation(education.id, { institution: event.target.value })}
                        placeholder="Universitas / Politeknik / SMK"
                      />
                    </Field>
                    <Field label="Jenjang">
                      <TextInput
                        value={education.degree}
                        onChange={(event) => updateEducation(education.id, { degree: event.target.value })}
                        placeholder="S1 / D3 / SMK"
                      />
                    </Field>
                    <Field label="Jurusan / Program Studi">
                      <TextInput
                        value={education.fieldOfStudy}
                        onChange={(event) => updateEducation(education.id, { fieldOfStudy: event.target.value })}
                        placeholder="Teknik Informatika / Akuntansi"
                      />
                    </Field>
                    <Field label="Tahun lulus">
                      <TextInput
                        value={education.graduationDate}
                        onChange={(event) => updateEducation(education.id, { graduationDate: event.target.value })}
                        placeholder="2025 atau 2021 - 2025"
                      />
                    </Field>
                    <Field label="IPK / Nilai (opsional)">
                      <TextInput
                        value={education.gpa}
                        onChange={(event) => updateEducation(education.id, { gpa: event.target.value })}
                        placeholder="3.74/4.00"
                      />
                    </Field>
                    <Field label="Prestasi / Beasiswa (opsional)">
                      <TextInput
                        value={education.achievements || ""}
                        onChange={(event) => updateEducation(education.id, { achievements: event.target.value })}
                        placeholder="Cum Laude / Penerima Beasiswa"
                      />
                    </Field>
                    <Field
                      label="Judul Tugas Akhir / Skripsi (opsional)"
                      className="sm:col-span-2"
                    >
                      <TextInput
                        value={education.thesisTitle || ""}
                        onChange={(event) => updateEducation(education.id, { thesisTitle: event.target.value })}
                        placeholder="Rancang Bangun Sistem Antrean Klinik Berbasis Web"
                      />
                    </Field>
                    <Field
                      label="Mata kuliah relevan (opsional)"
                      hint="Pisahkan dengan koma."
                      className="sm:col-span-2"
                    >
                      <CommaListArea
                        rows={2}
                        values={education.relevantCoursework ?? []}
                        onChangeValues={(vals) => updateEducation(education.id, { relevantCoursework: vals })}
                        placeholder="Basis Data, Jaringan Komputer, Rekayasa Perangkat Lunak"
                      />
                    </Field>
                  </div>
                </div>
              ))}
            </div>
          </SectionCard>
        ) : null}

        {activeTab === "projects" ? (
          <SectionCard
            title="Proyek & Tugas Akhir"
            description="Proyek kuliah, tugas akhir, freelance, atau karya mandiri. Urutkan dari yang paling baru atau paling relevan."
            accent="butter"
            icon={<CodeBlock size={20} weight="duotone" />}
            actions={
              <>
                {resume.projects.length >= 2 ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={sortProjectsChronologically}
                    className="gap-1.5"
                  >
                    <SortDescending size={15} weight="bold" aria-hidden="true" />
                    <span>Urutkan Terbaru</span>
                  </Button>
                ) : null}
                <Button type="button" onClick={addProject} className="gap-1.5">
                  <Plus size={15} weight="bold" aria-hidden="true" />
                  <span>Tambah Proyek</span>
                </Button>
              </>
            }
          >
            <div className="grid gap-5">
              <XyzGuideToggle />
              {resume.projects.length >= 2 && !isProjectsChronological(resume.projects) ? (
                <ChronologyWarningBanner
                  sectionLabel="proyek"
                  message="Proyek yang sedang berjalan atau paling baru dikerjakan sebaiknya ditempatkan di paling atas."
                  onSort={sortProjectsChronologically}
                />
              ) : null}

              {resume.projects.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#C2B49E] bg-white p-6 text-center">
                  <p className="text-sm font-bold text-[#251813]">Belum ada proyek</p>
                  <p className="mt-1 text-xs text-[#4E3E36]">
                    Tambahkan proyek kuliah, skripsi, atau proyek pribadi untuk menunjukkan keahlianmu.
                  </p>
                  <Button type="button" className="mt-4 gap-1.5" onClick={addProject}>
                    <Plus size={15} weight="bold" aria-hidden="true" />
                    <span>Tambah Proyek</span>
                  </Button>
                </div>
              ) : (
                resume.projects.map((project, projIdx) => (
                  <motion.div
                    key={project.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="rounded-xl border border-[#D9CEBC] bg-white p-4 sm:p-5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-4 border-b border-[#D9CEBC] pb-2.5">
                      <span className="text-xs font-bold uppercase tracking-wider text-[#59483F]">
                        Proyek #{projIdx + 1}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <EntryOrderControls
                          index={projIdx}
                          total={resume.projects.length}
                          itemLabel={`Proyek #${projIdx + 1}`}
                          onMoveUp={() => moveProject(project.id, "up")}
                          onMoveDown={() => moveProject(project.id, "down")}
                        />
                        <button
                          type="button"
                          onClick={() => removeProject(project.id)}
                          className="inline-flex items-center gap-1 min-h-[44px] px-2.5 text-xs font-bold text-[#7B1F14] hover:underline cursor-pointer"
                        >
                          <Trash size={14} weight="duotone" aria-hidden="true" />
                          <span>Hapus proyek</span>
                        </button>
                      </div>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2 items-start">
                      <Field label="Nama proyek atau studi kasus">
                        <TextInput
                          value={project.name}
                          onChange={(event) => updateProject(project.id, { name: event.target.value })}
                          placeholder="Contoh: Aplikasi Inventaris Lab Komputer"
                        />
                      </Field>
                      <Field label="Konteks / Jenis proyek" hint="Contoh: Proyek Tugas Akhir, Proyek Kuliah, Freelance.">
                        <TextInput
                          value={project.context}
                          onChange={(event) => updateProject(project.id, { context: event.target.value })}
                          placeholder="Proyek Kuliah"
                        />
                      </Field>
                      <Field label="Peran kamu di proyek ini">
                        <TextInput
                          value={project.role}
                          onChange={(event) => updateProject(project.id, { role: event.target.value })}
                          placeholder="Contoh: Frontend Developer / Analis Data"
                        />
                      </Field>
                      <Field label="Periode pengerjaan" hint="Contoh: Jan 2025 - May 2025.">
                        <TextInput
                          value={project.period}
                          onChange={(event) => updateProject(project.id, { period: event.target.value })}
                          placeholder="Jan 2025 - May 2025"
                        />
                      </Field>
                      <Field label="Alat / Teknologi yang dipakai" hint="Pisahkan dengan koma.">
                        <CommaListArea
                          rows={2}
                          values={project.technologies}
                          onChangeValues={(vals) => updateProject(project.id, { technologies: vals })}
                          placeholder="Next.js, PostgreSQL, Excel, Figma"
                        />
                      </Field>
                      <Field label="Tautan proyek / GitHub (opsional)">
                        <TextInput
                          value={project.url || ""}
                          onChange={(event) => updateProject(project.id, { url: event.target.value })}
                          placeholder="github.com/..."
                        />
                      </Field>
                    </div>

                    <div className="mt-4 border-t border-[#D9CEBC] pt-4 grid gap-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-bold text-[#251813]">Poin hal yang kamu kerjakan & hasilnya</p>
                        <BulletCountChip bullets={project.bulletPoints} ideal="2-4 poin" />
                      </div>
                      {project.bulletPoints.map((bullet, bIdx) => (
                        <div key={`${project.id}-b-${bIdx}`} className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-start">
                          <div className="flex-1">
                            <TextArea
                              rows={2}
                              value={bullet}
                              onChange={(event) => updateProjectBullet(project.id, bIdx, event.target.value)}
                              placeholder="Contoh: Membangun modul pelacakan 180+ perangkat lab menggunakan PostgreSQL untuk menggantikan pencatatan manual."
                            />
                            <BulletHygieneHints bullet={bullet} />
                          </div>
                          <Button
                            type="button"
                            variant="danger"
                            onClick={() => removeProjectBullet(project.id, bIdx)}
                            className="shrink-0 self-end sm:self-start"
                          >
                            Hapus
                          </Button>
                        </div>
                      ))}
                      <div>
                        <Button type="button" variant="secondary" onClick={() => addProjectBullet(project.id)} className="gap-1.5">
                          <Plus size={14} weight="bold" aria-hidden="true" />
                          <span>Tambah Poin Proyek</span>
                        </Button>
                      </div>
                    </div>
                  </motion.div>
                ))
              )}
            </div>
          </SectionCard>
        ) : null}

        {activeTab === "experience" ? (
          <SectionCard
            title={isFresh ? "Magang, PKL, & Kerja" : "Pengalaman Kerja"}
            description={
              isFresh
                ? "Boleh dikosongkan jika belum ada. Jika lebih dari satu, taruh posisi aktif (Sekarang) atau paling baru di atas."
                : "Urutkan dari pengalaman yang masih berjalan (Sekarang) atau paling baru di paling atas."
            }
            accent="sky"
            icon={<Briefcase size={20} weight="duotone" />}
            actions={
              <>
                {resume.workExperience.length >= 2 ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={sortExperiencesChronologically}
                    className="gap-1.5"
                  >
                    <SortDescending size={15} weight="bold" aria-hidden="true" />
                    <span>Urutkan Terbaru</span>
                  </Button>
                ) : null}
                <Button type="button" variant="secondary" onClick={addExperience} className="gap-1.5">
                  <Plus size={15} weight="bold" aria-hidden="true" />
                  <span>Tambah Pengalaman</span>
                </Button>
              </>
            }
          >
            <div className="grid gap-5">
              <XyzGuideToggle />
              {resume.workExperience.length >= 2 && !isWorkExperienceChronological(resume.workExperience) ? (
                <ChronologyWarningBanner
                  sectionLabel="pengalaman kerja"
                  message="Pengalaman yang masih berjalan (Sekarang/Present) dan yang paling baru selesai harus berada di paling atas."
                  onSort={sortExperiencesChronologically}
                />
              ) : null}

              {resume.workExperience.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#C2B49E] bg-white p-6 text-center">
                  <p className="text-sm font-bold text-[#251813]">Belum ada pengalaman kerja / magang</p>
                  <p className="mt-1 text-xs text-[#4E3E36]">
                    {isFresh
                      ? "Opsional untuk Fresh Graduate."
                      : "Klik tombol di bawah untuk menambahkan."}
                  </p>
                  <Button type="button" variant="secondary" className="mt-4 gap-1.5" onClick={addExperience}>
                    <Plus size={15} weight="bold" aria-hidden="true" />
                    <span>Tambah Pengalaman</span>
                  </Button>
                </div>
              ) : (
                resume.workExperience.map((experience, expIndex) => (
                  <motion.div
                    key={experience.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="rounded-xl border border-[#D9CEBC] bg-white p-4 sm:p-5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-4 border-b border-[#D9CEBC] pb-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold uppercase tracking-wider text-[#59483F]">
                          Pengalaman #{expIndex + 1}
                        </span>
                        {experience.isCurrent ? (
                          <span className="rounded-md border border-[#9FD499] bg-[#DFF5DA] px-2 py-0.5 text-[11px] font-bold text-[#144C32]">
                            Aktif
                          </span>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <EntryOrderControls
                          index={expIndex}
                          total={resume.workExperience.length}
                          itemLabel={`Pengalaman #${expIndex + 1}`}
                          onMoveUp={() => moveExperience(experience.id, "up")}
                          onMoveDown={() => moveExperience(experience.id, "down")}
                        />
                        <button
                          type="button"
                          onClick={() => removeExperience(experience.id)}
                          className="inline-flex items-center gap-1 min-h-[44px] px-2.5 text-xs font-bold text-[#7B1F14] hover:underline cursor-pointer"
                        >
                          <Trash size={14} weight="duotone" aria-hidden="true" />
                          <span>Hapus bagian ini</span>
                        </button>
                      </div>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2 items-start">
                      <Field label="Nama perusahaan atau instansi">
                        <TextInput
                          value={experience.company}
                          onChange={(event) => updateExperience(experience.id, { company: event.target.value })}
                          placeholder="PT / Instansi / Rumah Sakit"
                        />
                      </Field>
                      <Field label="Posisi atau jabatan">
                        <TextInput
                          value={experience.role}
                          onChange={(event) => updateExperience(experience.id, { role: event.target.value })}
                          placeholder="Contoh: IT Support Intern / Admin Gudang"
                        />
                      </Field>
                      <Field label="Jenis posisi">
                        <SelectInput
                          value={experience.type ?? "fulltime"}
                          onChange={(event) =>
                            updateExperience(experience.id, { type: event.target.value as WorkType })
                          }
                        >
                          <option value="fulltime">Penuh Waktu (Full-time)</option>
                          <option value="internship">Magang / PKL / MSIB</option>
                          <option value="parttime">Paruh Waktu (Part-time)</option>
                          <option value="freelance">Freelance / Kontrak Proyek</option>
                        </SelectInput>
                      </Field>
                      <Field label="Kota / Lokasi (opsional)">
                        <TextInput
                          value={experience.location || ""}
                          onChange={(event) => updateExperience(experience.id, { location: event.target.value })}
                          placeholder="Jakarta / Remote"
                        />
                      </Field>
                      <Field label="Tanggal mulai">
                        <TextInput
                          value={experience.startDate}
                          onChange={(event) => updateExperience(experience.id, { startDate: event.target.value })}
                          placeholder="Aug 2024"
                        />
                      </Field>
                      <div className="flex flex-col gap-2">
                        <Field label="Tanggal selesai">
                          <TextInput
                            value={experience.isCurrent ? "Present" : experience.endDate}
                            disabled={experience.isCurrent}
                            onChange={(event) =>
                              updateExperience(experience.id, {
                                endDate: event.target.value,
                                isCurrent: /^(present|sekarang)$/i.test(event.target.value.trim())
                              })
                            }
                            placeholder="Dec 2024"
                          />
                        </Field>
                        <label className="inline-flex items-center gap-2 text-xs sm:text-sm font-medium text-[#251813] cursor-pointer min-h-[44px]">
                          <input
                            type="checkbox"
                            className="checkbox checkbox-sm border-[#251813]/40 checked:bg-[#1F6B57] checked:border-[#1F6B57]"
                            checked={experience.isCurrent}
                            onChange={(event) =>
                              updateExperience(experience.id, {
                                isCurrent: event.target.checked,
                                endDate: event.target.checked ? "Present" : ""
                              })
                            }
                          />
                          <span>Masih aktif bekerja / magang di sini</span>
                        </label>
                      </div>
                    </div>

                    {hasInvertedWorkDateRange(experience) ? (
                      <p
                        role="alert"
                        className="mt-3 rounded-xl border border-[#E9A590] bg-[#FFE3D8] px-3 py-2 text-xs font-semibold text-[#7B1F14]"
                      >
                        Tanggal selesai lebih awal dari tanggal mulai. Periksa kembali periode kerja ini.
                      </p>
                    ) : null}

                    <div className="mt-4 border-t border-[#D9CEBC] pt-4 grid gap-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-bold text-[#251813]">Poin-poin pencapaian</p>
                          <p className="text-xs text-[#59483F] mt-0.5">
                            Tulis tindakan nyata, alat yang dipakai, dan angka hasil terukur jika datanya ada.
                          </p>
                        </div>
                        <BulletCountChip bullets={experience.bulletPoints} ideal="2-5 poin" />
                      </div>

                      <div className="grid gap-2.5">
                        {experience.bulletPoints.map((bullet, index) => (
                          <div
                            key={`${experience.id}-${index}`}
                            className="flex flex-col sm:flex-row gap-2 sm:items-start"
                          >
                            <div className="flex-1">
                              <TextArea
                                rows={2}
                                value={bullet}
                                onChange={(event) => updateBullet(experience.id, index, event.target.value)}
                                placeholder="Contoh: Menangani troubleshooting 15+ tiket perangkat keras dan jaringan LAN setiap minggu untuk unit administrasi."
                              />
                              <BulletHygieneHints bullet={bullet} />
                            </div>
                            <Button
                              type="button"
                              variant="danger"
                              onClick={() => removeBullet(experience.id, index)}
                              aria-label={`Hapus poin ke-${index + 1}`}
                              className="shrink-0 self-end sm:self-start"
                            >
                              Hapus
                            </Button>
                          </div>
                        ))}
                      </div>

                      <div>
                        <Button type="button" variant="secondary" onClick={() => addBullet(experience.id)} className="gap-1.5">
                          <Plus size={14} weight="bold" aria-hidden="true" />
                          <span>Tambah Poin Pencapaian</span>
                        </Button>
                      </div>
                    </div>
                  </motion.div>
                ))
              )}
            </div>
          </SectionCard>
        ) : null}

        {activeTab === "organizations" ? (
          <SectionCard
            title="Organisasi & Kepanitiaan"
            description="Kegiatan kampus, UKM, kepanitiaan, atau relawan. Urutkan dari yang masih aktif atau paling baru."
            accent="sage"
            icon={<UsersThree size={20} weight="duotone" />}
            actions={
              <>
                {resume.organizations.length >= 2 ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={sortOrganizationsChronologically}
                    className="gap-1.5"
                  >
                    <SortDescending size={15} weight="bold" aria-hidden="true" />
                    <span>Urutkan Terbaru</span>
                  </Button>
                ) : null}
                <Button type="button" variant="secondary" onClick={addOrganization} className="gap-1.5">
                  <Plus size={15} weight="bold" aria-hidden="true" />
                  <span>Tambah Organisasi</span>
                </Button>
              </>
            }
          >
            <div className="grid gap-5">
              <XyzGuideToggle />
              {resume.organizations.length >= 2 && !isOrganizationsChronological(resume.organizations) ? (
                <ChronologyWarningBanner
                  sectionLabel="organisasi"
                  message="Pengalaman organisasi yang masih aktif atau paling baru sebaiknya berada di paling atas."
                  onSort={sortOrganizationsChronologically}
                />
              ) : null}

              {resume.organizations.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#C2B49E] bg-white p-6 text-center">
                  <p className="text-sm font-bold text-[#251813]">Belum ada organisasi atau kepanitiaan</p>
                  <p className="mt-1 text-xs sm:text-sm text-[#4E3E36] max-w-lg mx-auto">
                    Tambahkan pengalaman HMJ, BEM, UKM, panitia seminar, atau kegiatan sosial/relawan jika ada.
                  </p>
                  <Button type="button" variant="secondary" className="mt-4 gap-1.5" onClick={addOrganization}>
                    <Plus size={15} weight="bold" aria-hidden="true" />
                    <span>Tambah Organisasi / Kepanitiaan</span>
                  </Button>
                </div>
              ) : (
                resume.organizations.map((org, orgIdx) => {
                  const orgDates = resolveOrganizationDates(org);
                  return (
                    <motion.div
                      key={org.id}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="rounded-xl border border-[#D9CEBC] bg-white p-4 sm:p-5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-4 border-b border-[#D9CEBC] pb-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold uppercase tracking-wider text-[#59483F]">
                            Organisasi #{orgIdx + 1}
                          </span>
                          {orgDates.isCurrent ? (
                            <span className="rounded-md border border-[#9FD499] bg-[#DFF5DA] px-2 py-0.5 text-[11px] font-bold text-[#144C32]">
                              Aktif
                            </span>
                          ) : null}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <EntryOrderControls
                            index={orgIdx}
                            total={resume.organizations.length}
                            itemLabel={`Organisasi #${orgIdx + 1}`}
                            onMoveUp={() => moveOrganization(org.id, "up")}
                            onMoveDown={() => moveOrganization(org.id, "down")}
                          />
                          <button
                            type="button"
                            onClick={() => removeOrganization(org.id)}
                            className="inline-flex items-center gap-1 min-h-[44px] px-2.5 text-xs font-bold text-[#7B1F14] hover:underline cursor-pointer"
                          >
                            <Trash size={14} weight="duotone" aria-hidden="true" />
                            <span>Hapus</span>
                          </button>
                        </div>
                      </div>

                      <div className="grid gap-4 sm:grid-cols-2 items-start">
                        <Field label="Nama organisasi atau kepanitiaan">
                          <TextInput
                            value={org.organization}
                            onChange={(event) => updateOrganization(org.id, { organization: event.target.value })}
                            placeholder="Himpunan Mahasiswa / Panitia Seminar Nasional"
                          />
                        </Field>
                        <Field label="Jabatan atau peran">
                          <TextInput
                            value={org.role}
                            onChange={(event) => updateOrganization(org.id, { role: event.target.value })}
                            placeholder="Koordinator Acara / Staf Hubungan Masyarakat"
                          />
                        </Field>
                        <Field label="Tanggal mulai">
                          <TextInput
                            value={orgDates.startDate}
                            onChange={(event) => updateOrganization(org.id, { startDate: event.target.value })}
                            placeholder="Feb 2023"
                          />
                        </Field>
                        <div className="flex flex-col gap-2">
                          <Field label="Tanggal selesai">
                            <TextInput
                              value={orgDates.isCurrent ? "Present" : orgDates.endDate}
                              disabled={orgDates.isCurrent}
                              onChange={(event) =>
                                updateOrganization(org.id, {
                                  endDate: event.target.value,
                                  isCurrent: /^(present|sekarang|saat ini)$/i.test(event.target.value.trim())
                                })
                              }
                              placeholder="Jan 2024"
                            />
                          </Field>
                          <label className="inline-flex items-center gap-2 text-xs sm:text-sm font-medium text-[#251813] cursor-pointer min-h-[44px]">
                            <input
                              type="checkbox"
                              className="checkbox checkbox-sm border-[#251813]/40 checked:bg-[#1F6B57] checked:border-[#1F6B57]"
                              checked={orgDates.isCurrent}
                              onChange={(event) =>
                                updateOrganization(org.id, {
                                  isCurrent: event.target.checked,
                                  endDate: event.target.checked ? "Present" : ""
                                })
                              }
                            />
                            <span>Masih aktif di organisasi / kepanitiaan ini</span>
                          </label>
                        </div>
                      </div>

                      {hasInvertedOrganizationDateRange(org) ? (
                        <p
                          role="alert"
                          className="mt-3 rounded-xl border border-[#E9A590] bg-[#FFE3D8] px-3 py-2 text-xs font-semibold text-[#7B1F14]"
                        >
                          Tanggal selesai lebih awal dari tanggal mulai. Periksa kembali periode organisasi ini.
                        </p>
                      ) : null}

                      <div className="mt-4 border-t border-[#D9CEBC] pt-4 grid gap-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-sm font-bold text-[#251813]">Kontribusi & hasil kegiatan</p>
                          <BulletCountChip bullets={org.bulletPoints} ideal="2-4 poin" />
                        </div>
                        {org.bulletPoints.map((bullet, bIdx) => (
                          <div key={`${org.id}-b-${bIdx}`} className="flex flex-col sm:flex-row gap-2 sm:items-start">
                            <div className="flex-1">
                              <TextArea
                                rows={2}
                                value={bullet}
                                onChange={(event) => updateOrganizationBullet(org.id, bIdx, event.target.value)}
                                placeholder="Contoh: Mengkoordinasikan 4 lokakarya pelatihan teknologi yang diikuti 160 peserta mahasiswa."
                              />
                              <BulletHygieneHints bullet={bullet} />
                            </div>
                            <Button
                              type="button"
                              variant="danger"
                              onClick={() => removeOrganizationBullet(org.id, bIdx)}
                              className="shrink-0 self-end sm:self-start"
                            >
                              Hapus
                            </Button>
                          </div>
                        ))}
                        <div>
                          <Button type="button" variant="secondary" onClick={() => addOrganizationBullet(org.id)} className="gap-1.5">
                            <Plus size={14} weight="bold" aria-hidden="true" />
                            <span>Tambah Poin Kontribusi</span>
                          </Button>
                        </div>
                      </div>
                    </motion.div>
                  );
                })
              )}
            </div>
          </SectionCard>
        ) : null}

        {activeTab === "certifications" ? (
          <SectionCard
            title="Sertifikasi & Pelatihan"
            description="Kursus, bootcamp, atau sertifikat kompetensi relevan. Urutkan dari tahun terbaru."
            accent="butter"
            icon={<Certificate size={20} weight="duotone" />}
            actions={
              <>
                {resume.certificationItems.length >= 2 ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={sortCertificationsChronologically}
                    className="gap-1.5"
                  >
                    <SortDescending size={15} weight="bold" aria-hidden="true" />
                    <span>Urutkan Terbaru</span>
                  </Button>
                ) : null}
                <Button type="button" variant="secondary" onClick={addCertification} className="gap-1.5">
                  <Plus size={15} weight="bold" aria-hidden="true" />
                  <span>Tambah Sertifikasi</span>
                </Button>
              </>
            }
          >
            {resume.certificationItems.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#C2B49E] bg-white p-6 text-center">
                <p className="text-sm font-bold text-[#251813]">Belum ada sertifikasi</p>
                <p className="mt-1 text-xs text-[#4E3E36]">Opsional. Tambahkan jika ada sertifikat atau bootcamp relevan.</p>
                <Button type="button" variant="secondary" className="mt-4 gap-1.5" onClick={addCertification}>
                  <Plus size={15} weight="bold" aria-hidden="true" />
                  <span>Tambah Sertifikasi</span>
                </Button>
              </div>
            ) : (
              <div className="grid gap-4">
                {resume.certificationItems.length >= 2 &&
                !isCertificationsChronological(resume.certificationItems) ? (
                  <ChronologyWarningBanner
                    sectionLabel="sertifikasi"
                    message="Sertifikat atau pelatihan dengan tahun terbaru sebaiknya berada di paling atas."
                    onSort={sortCertificationsChronologically}
                  />
                ) : null}
                {resume.certificationItems.map((cert, certIdx) => (
                  <motion.div
                    key={cert.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="rounded-xl border border-[#D9CEBC] bg-white p-4 sm:p-5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3 border-b border-[#D9CEBC] pb-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-[#59483F]">
                        Sertifikasi #{certIdx + 1}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <EntryOrderControls
                          index={certIdx}
                          total={resume.certificationItems.length}
                          itemLabel={`Sertifikasi #${certIdx + 1}`}
                          onMoveUp={() => moveCertification(cert.id, "up")}
                          onMoveDown={() => moveCertification(cert.id, "down")}
                        />
                        <button
                          type="button"
                          onClick={() => removeCertification(cert.id)}
                          className="inline-flex items-center gap-1 min-h-[44px] px-2.5 text-xs font-bold text-[#7B1F14] hover:underline cursor-pointer"
                        >
                          <Trash size={14} weight="duotone" aria-hidden="true" />
                          <span>Hapus</span>
                        </button>
                      </div>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-3 items-start">
                      <Field label="Nama sertifikasi / pelatihan" className="sm:col-span-2">
                        <TextInput
                          value={cert.name}
                          onChange={(event) => updateCertification(cert.id, { name: event.target.value })}
                          placeholder="Contoh: Junior Network Administrator (VSGA)"
                        />
                      </Field>
                      <Field label="Tahun">
                        <TextInput
                          value={cert.year}
                          onChange={(event) => updateCertification(cert.id, { year: event.target.value })}
                          placeholder="2024"
                        />
                      </Field>
                      <Field label="Lembaga penerbit" className="sm:col-span-3">
                        <TextInput
                          value={cert.issuer}
                          onChange={(event) => updateCertification(cert.id, { issuer: event.target.value })}
                          placeholder="Contoh: Kominfo / BNSP / Dicoding Indonesia"
                        />
                      </Field>
                    </div>
                  </motion.div>
                ))}
              </div>
            )}
          </SectionCard>
        ) : null}

        {activeTab === "skills" ? (
          <SectionCard
            title="Keahlian & Alat"
            description="Digunakan langsung saat mencocokkan CV dengan syarat lowongan."
            accent="sky"
            icon={<Wrench size={20} weight="duotone" />}
            actions={
              skillMode === "grouped" ? (
                <Button type="button" variant="secondary" onClick={addSkillGroup} className="gap-1.5">
                  <Plus size={15} weight="bold" aria-hidden="true" />
                  <span>Tambah Kategori</span>
                </Button>
              ) : null
            }
          >
            <div className="grid gap-4">
              {/* Switcher Mode Kelompok Keahlian */}
              <div className="rounded-xl border border-[#94D1DF] bg-white p-3 sm:p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div>
                  <p className="text-xs sm:text-sm font-bold text-[#251813]">Tampilan keahlian di CV</p>
                  <p className="text-xs text-[#59483F] mt-0.5">Standar 3 kelompok atau kategori kustom.</p>
                </div>
                <div
                  role="group"
                  aria-label="Mode kelompok keahlian"
                  className="inline-flex rounded-xl border border-[#D9CEBC] bg-[#F3E7C8] p-1 shrink-0"
                >
                  <button
                    type="button"
                    onClick={handleSwitchToStandardMode}
                    className={`min-h-[38px] rounded-lg px-3 text-xs font-bold transition-colors ${
                      skillMode === "standard" ? "bg-white text-[#251813] shadow-2xs" : "text-[#4E3E36]"
                    }`}
                  >
                    3 Kelompok Standar
                  </button>
                  <button
                    type="button"
                    onClick={handleEnableGroupedMode}
                    className={`min-h-[38px] rounded-lg px-3 text-xs font-bold transition-colors ${
                      skillMode === "grouped" ? "bg-white text-[#251813] shadow-2xs" : "text-[#4E3E36]"
                    }`}
                  >
                    Kategori Kustom ({skillGroups.length})
                  </button>
                </div>
              </div>

              {skillMode === "grouped" ? (
                <div className="grid gap-3.5">
                  {skillGroups.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[#C2B49E] bg-white p-6 text-center">
                      <p className="text-sm font-bold text-[#251813]">Belum ada kategori keahlian kustom</p>
                      <Button type="button" variant="secondary" className="mt-3 gap-1.5" onClick={addSkillGroup}>
                        <Plus size={15} weight="bold" aria-hidden="true" />
                        <span>Tambah Kategori Pertama</span>
                      </Button>
                    </div>
                  ) : (
                    skillGroups.map((group, gIdx) => (
                      <div key={group.id} className="rounded-xl border border-[#D9CEBC] bg-white p-4 grid gap-3">
                        <div className="flex items-center justify-between gap-2 border-b border-[#D9CEBC] pb-2">
                          <span className="text-xs font-bold uppercase tracking-wider text-[#59483F]">
                            Kategori #{gIdx + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() => removeSkillGroup(group.id)}
                            className="inline-flex items-center gap-1 min-h-[36px] px-2 text-xs font-bold text-[#7B1F14] hover:underline"
                          >
                            <Trash size={14} weight="duotone" aria-hidden="true" />
                            <span>Hapus</span>
                          </button>
                        </div>
                        <div className="grid gap-3 sm:grid-cols-3 items-start">
                          <Field label="Nama kategori" hint="Contoh: Programming, Database, Tools.">
                            <TextInput
                              value={group.category}
                              onChange={(event) => updateSkillGroup(group.id, { category: event.target.value })}
                              placeholder="Programming"
                            />
                          </Field>
                          <Field
                            label="Daftar skill dalam kategori ini"
                            hint="Pisahkan dengan koma."
                            className="sm:col-span-2"
                          >
                            <CommaListArea
                              rows={2}
                              values={group.items}
                              onChangeValues={(vals) => updateSkillGroup(group.id, { items: vals })}
                              placeholder="Python, Go, SQL, JavaScript, TypeScript"
                            />
                          </Field>
                        </div>
                      </div>
                    ))
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" variant="secondary" onClick={addSkillGroup} className="gap-1.5">
                      <Plus size={15} weight="bold" aria-hidden="true" />
                      <span>Tambah Kategori Keahlian</span>
                    </Button>
                    <Button type="button" variant="ghost" onClick={handleSwitchToStandardMode}>
                      Beralih ke 3 Kelompok Standar
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="grid gap-4">
                  <Field label="Keahlian teknis (Hard Skills)" hint="Pisahkan dengan koma.">
                    <CommaListArea
                      rows={4}
                      values={resume.skills.hardSkills}
                      onChangeValues={(vals) => updateSkills("hardSkills", vals)}
                      placeholder="SQL, HTML, CSS, JavaScript, Jaringan LAN/WAN"
                    />
                  </Field>
                  <Field label="Alat & Software (Tools)" hint="Pisahkan dengan koma.">
                    <CommaListArea
                      rows={3}
                      values={resume.skills.tools}
                      onChangeValues={(vals) => updateSkills("tools", vals)}
                      placeholder="Microsoft Excel, Microsoft Word, Git, MySQL, Figma"
                    />
                  </Field>
                  <Field label="Kompetensi pendukung (Soft Skills)" hint="Pisahkan dengan koma.">
                    <CommaListArea
                      rows={3}
                      values={resume.skills.softSkills}
                      onChangeValues={(vals) => updateSkills("softSkills", vals)}
                      placeholder="Komunikasi, Kerja Tim, Teliti"
                    />
                  </Field>
                </div>
              )}
            </div>
          </SectionCard>
        ) : null}
      </div>
    </div>
  );
};
