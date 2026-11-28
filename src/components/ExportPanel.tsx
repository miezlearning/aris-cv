"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowCounterClockwise,
  ArrowsClockwise,
  ArrowsInLineVertical,
  ArrowsSplit,
  Briefcase,
  CaretDown,
  Check,
  CheckCircle,
  Copy,
  DownloadSimple,
  Export,
  Eye,
  FileDoc,
  FilePdf,
  FileTxt,
  Image as ImageIcon,
  Layout,
  Rows,
  SealCheck,
  ShieldCheck,
  SortDescending,
  TextAlignLeft,
  Translate,
  WarningCircle
} from "@phosphor-icons/react";
import { LiveAtsBar } from "@/components/LiveAtsBar";
import { LocalAiControlPanel } from "@/components/LocalAiControlPanel";
import { TranslationComparePanel } from "@/components/TranslationComparePanel";
import { Button, SectionCard } from "@/components/ui";
import { buildAtsFileName, collectPreExportAtsWarnings } from "@/lib/ats/hygiene";
import { runProfileCondense, runProfileTranslation } from "@/lib/client-ai-actions";
import { buildPlainTextResume, exportDocx, exportImage, exportPdf, exportTextFallback } from "@/lib/exporters";
import { useLiveAts } from "@/lib/live-ats";
import { resolveActiveAiConfig } from "@/lib/local-ai/engine";
import {
  buildResumeDocument,
  estimateA4Pages,
  getRecommendedMaxPages
} from "@/lib/resume-document";
import { useCvStore } from "@/lib/store";
import type { CvLanguage, CvTemplate } from "@/types/resume";

const TEMPLATE_OPTIONS: Array<{
  value: CvTemplate;
  label: string;
  badge: string;
  hint: string;
  icon: ReactNode;
}> = [
  {
    value: "compact_centered",
    label: "ATS Padat",
    badge: "Muat 1 Hal.",
    hint: "Ringkas untuk pengalaman padat agar muat 1 halaman A4.",
    icon: <Rows size={17} weight="duotone" aria-hidden="true" />
  },
  {
    value: "classic_editorial",
    label: "ATS Standar",
    badge: "Umum",
    hint: "Jarak baris lebih lega dan nyaman dibaca HR.",
    icon: <Layout size={17} weight="duotone" aria-hidden="true" />
  },
  {
    value: "executive_left",
    label: "ATS Formal Serif",
    badge: "Formal",
    hint: "Header rata kiri dengan tipografi Serif klasik.",
    icon: <TextAlignLeft size={17} weight="duotone" aria-hidden="true" />
  },
  {
    value: "modern_corporate",
    label: "ATS Korporat",
    badge: "Foto · Multi-Hal.",
    hint: "Aksen biru rata kiri, mendukung pas foto 3:4 dan bebas lebih dari 1 halaman.",
    icon: <Briefcase size={17} weight="duotone" aria-hidden="true" />
  }
];

type ExportFormat = "pdf" | "docx" | "png" | "jpeg" | "txt";

const EXPORT_FORMAT_GROUPS: Array<{
  group: string;
  items: Array<{
    value: ExportFormat;
    shortBadge: string;
    label: string;
    tag: string;
    ext: string;
    description: string;
    tintClass: string;
    icon: ReactNode;
  }>;
}> = [
  {
    group: "Dokumen Lamaran",
    items: [
      {
        value: "pdf",
        shortBadge: "PDF",
        label: "Dokumen PDF (A4)",
        tag: "Siap Kirim",
        ext: "pdf",
        description: "Tata letak 1 kolom linear dan teks dapat diseleksi mesin ATS.",
        tintClass: "bg-[#FFE3D8] text-[#7B1F14]",
        icon: <FilePdf size={16} weight="duotone" aria-hidden="true" />
      },
      {
        value: "docx",
        shortBadge: "DOCX",
        label: "Dokumen Word (DOCX)",
        tag: "Bisa Diedit",
        ext: "docx",
        description: "Mudah disesuaikan ulang di Microsoft Word atau Google Docs.",
        tintClass: "bg-[#D6F3FA] text-[#124959]",
        icon: <FileDoc size={16} weight="duotone" aria-hidden="true" />
      }
    ]
  },
  {
    group: "Gambar Cepat (Chat / WA)",
    items: [
      {
        value: "png",
        shortBadge: "PNG",
        label: "Gambar PNG (HD)",
        tag: "Paling Tajam",
        ext: "png",
        description: "Resolusi tinggi dan tajam untuk dikirim lewat WhatsApp atau Telegram.",
        tintClass: "bg-[#DFF5DA] text-[#144C32]",
        icon: <ImageIcon size={16} weight="duotone" aria-hidden="true" />
      },
      {
        value: "jpeg",
        shortBadge: "JPG",
        label: "Gambar JPG (HD)",
        tag: "Ukuran Ringan",
        ext: "jpg",
        description: "Ukuran file lebih ringkas untuk pratinjau cepat atau chat.",
        tintClass: "bg-[#DFF5DA] text-[#144C32]",
        icon: <ImageIcon size={16} weight="duotone" aria-hidden="true" />
      }
    ]
  },
  {
    group: "Cadangan Teks",
    items: [
      {
        value: "txt",
        shortBadge: "TXT",
        label: "Teks Polos (TXT)",
        tag: "Salin Form",
        ext: "txt",
        description: "Praktis untuk disalin ke formulir rekrutmen online.",
        tintClass: "bg-[#FFF0A8] text-[#4A3A2E]",
        icon: <FileTxt size={16} weight="duotone" aria-hidden="true" />
      }
    ]
  }
];

const ALL_EXPORT_FORMATS = EXPORT_FORMAT_GROUPS.flatMap((g) => g.items);

const LANGUAGE_OPTIONS: Array<{ value: CvLanguage; label: string; hint: string }> = [
  {
    value: "auto",
    label: "Sesuai Asli",
    hint: "Ikuti bahasa asli teks CV kamu."
  },
  {
    value: "id",
    label: "Bahasa Indonesia",
    hint: "Judul seksi dan isi CV berbahasa Indonesia."
  },
  {
    value: "en",
    label: "English (ATS)",
    hint: "Terjemahkan CV ke Bahasa Inggris."
  }
];

export const ExportPanel = () => {
  const resume = useCvStore((state) => state.resumeProfile);
  const jobTarget = useCvStore((state) => state.jobTarget);
  const sortExperiencesChronologically = useCvStore((state) => state.sortExperiencesChronologically);
  const cvLanguage = useCvStore((state) => state.cvLanguage);
  const setCvLanguage = useCvStore((state) => state.setCvLanguage);
  const cvTemplate = useCvStore((state) => state.cvTemplate);
  const setCvTemplate = useCvStore((state) => state.setCvTemplate);
  const autoTranslateContent = useCvStore((state) => state.autoTranslateContent);
  const setAutoTranslateContent = useCvStore((state) => state.setAutoTranslateContent);
  const setAiTranslatedProfile = useCvStore((state) => state.setAiTranslatedProfile);
  const applyTranslationToEditor = useCvStore((state) => state.applyTranslationToEditor);
  const preTranslationBackup = useCvStore((state) => state.preTranslationBackup);
  const restorePreTranslationBackup = useCvStore((state) => state.restorePreTranslationBackup);
  const applyCondensedProfile = useCvStore((state) => state.applyCondensedProfile);
  const setShowPhoto = useCvStore((state) => state.setShowPhoto);
  const setActiveMasterTab = useCvStore((state) => state.setActiveMasterTab);
  const translationStatus = useCvStore((state) => state.translationStatus);
  const setTranslationRuntime = useCvStore((state) => state.setTranslationRuntime);

  const aiEnabled = useCvStore((state) => state.aiEnabled);
  const localAiMode = useCvStore((state) => state.localAiMode);
  const localAiStatus = useCvStore((state) => state.localAiStatus);
  const webLlmModelId = useCvStore((state) => state.webLlmModelId);
  const localServerUrl = useCvStore((state) => state.localServerUrl);
  const localServerModel = useCvStore((state) => state.localServerModel);
  const restApiFormat = useCvStore((state) => state.restApiFormat);
  const restApiUrl = useCvStore((state) => state.restApiUrl);
  const restApiModel = useCvStore((state) => state.restApiModel);
  const restApiKey = useCvStore((state) => state.restApiKey);

  const [message, setMessage] = useState("");
  const [translateProgress, setTranslateProgress] = useState("");
  const [busy, setBusy] = useState<ExportFormat | "translate" | "condense" | "">("");
  const [selectedFormat, setSelectedFormat] = useState<ExportFormat>("pdf");
  const [formatMenuOpen, setFormatMenuOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [atsPreviewOpen, setAtsPreviewOpen] = useState(false);
  const [copiedPlainText, setCopiedPlainText] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!formatMenuOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setFormatMenuOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setFormatMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleEscape);
    return () => {
      window.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleEscape);
    };
  }, [formatMenuOpen]);

  const activeLocalConfig = resolveActiveAiConfig({
    aiEnabled,
    localAiStatus,
    localAiMode,
    webLlmModelId,
    localServerUrl,
    localServerModel,
    restApiFormat,
    restApiUrl,
    restApiModel,
    restApiKey
  });

  const {
    activeLang,
    translatedOverride,
    isTranslatedView,
    translationSourceLabel,
    contentHash: currentHash,
    translationAudit
  } = useLiveAts();

  const buildOptions = {
    template: cvTemplate,
    translateContent: isTranslatedView,
    translatedOverride
  };
  const exportOptions = {
    ...buildOptions,
    targetJobTitle: jobTarget.jobTitle
  };

  const document = buildResumeDocument(resume, activeLang, buildOptions);
  const pageInfo = estimateA4Pages(document);
  const activeTemplateMeta = TEMPLATE_OPTIONS.find((t) => t.value === cvTemplate) ?? TEMPLATE_OPTIONS[0];
  const atsBaseFileName = buildAtsFileName(resume, activeLang, jobTarget.jobTitle);
  const preExportWarnings = document.isEmpty ? [] : collectPreExportAtsWarnings(resume);
  const plainTextSnapshot = atsPreviewOpen && !document.isEmpty ? buildPlainTextResume(resume, activeLang, buildOptions) : "";

  const handleCopyPlainText = async () => {
    if (!plainTextSnapshot || typeof navigator === "undefined" || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(plainTextSnapshot);
      setCopiedPlainText(true);
      window.setTimeout(() => setCopiedPlainText(false), 2000);
    } catch {
      setMessage("Gagal menyalin teks ke clipboard. Kamu tetap bisa menyalinnya secara manual atau mengunduh TXT.");
    }
  };

  const runExport = async (kind: "pdf" | "docx" | "txt" | "png" | "jpeg") => {
    if (document.isEmpty) return;

    try {
      setBusy(kind);
      setMessage("");
      if (kind === "pdf") await exportPdf(resume, activeLang, exportOptions);
      if (kind === "docx") await exportDocx(resume, activeLang, exportOptions);
      if (kind === "txt") exportTextFallback(resume, activeLang, exportOptions);
      if (kind === "png" || kind === "jpeg") {
        const res = await exportImage(resume, activeLang, { ...exportOptions, format: kind });
        setMessage(
          res.pageCount > 1
            ? `${res.pageCount} gambar halaman CV (${res.fileNames.join(", ")}) berhasil diunduh ke perangkatmu.`
            : `Gambar CV ${res.fileNames[0]} (${activeTemplateMeta.label}) berhasil diunduh ke perangkatmu.`
        );
        return;
      }
      setMessage(
        `Berkas ${atsBaseFileName}.${kind} (${activeTemplateMeta.label}, ${
          activeLang === "id" ? "Bahasa Indonesia" : "Full ATS English"
        }) berhasil diunduh ke perangkatmu.`
      );
    } catch (error) {
      const fallback = error instanceof Error ? error.message : "Berkas gagal dibuat.";
      setMessage(`${fallback} Coba unduh versi TXT sebagai cadangan.`);
    } finally {
      setBusy("");
    }
  };

  const handleAiTranslatePolish = async () => {
    if (document.isEmpty) return;
    setBusy("translate");
    setMessage("");
    setTranslateProgress("");
    setTranslationRuntime({ translationStatus: "translating", translationError: "" });

    const langLabel = activeLang === "en" ? "English ATS" : "Bahasa Indonesia ATS";

    try {
      const result = await runProfileTranslation({
        resume,
        targetLang: activeLang,
        activeLocalConfig,
        onProgress: (txt) => setTranslateProgress(txt)
      });

      setAiTranslatedProfile(activeLang, result.profile, currentHash, result.providerLabel);
      setCvLanguage(activeLang);
      setAutoTranslateContent(true);
      setTranslationRuntime({ translationStatus: "idle", translationError: "" });
      setMessage(
        result.provider === "deterministic"
          ? `Terjemahan ${langLabel} lokal aktif (offline). Buka 'Buka Teks Asli & Sunting Terjemahan' jika perlu penyuntingan manual.`
          : `Terjemahan ${langLabel} berhasil diperbarui lewat ${result.providerLabel} tanpa mengirim identitas pribadimu.`
      );
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : `Menggunakan terjemahan ${langLabel} lokal secara bawaan.`;
      setTranslationRuntime({ translationStatus: "error", translationError: errMsg });
      setMessage(errMsg);
    } finally {
      setBusy("");
      setTranslateProgress("");
    }
  };

  const condenseTarget: 1 | 2 =
    cvTemplate === "modern_corporate"
      ? 2
      : resume.experienceLevel === "experienced" && pageInfo.estimatedPages > 2
      ? 2
      : 1;
  const recommendedMaxPages = getRecommendedMaxPages(cvTemplate, resume.experienceLevel);
  const isCorporate = cvTemplate === "modern_corporate";
  const showCondenseBtn = !document.isEmpty && pageInfo.estimatedPages > recommendedMaxPages;
  const selectedMeta =
    ALL_EXPORT_FORMATS.find((item) => item.value === selectedFormat) ?? ALL_EXPORT_FORMATS[0];

  const handleCondenseFromExport = async () => {
    if (document.isEmpty || busy) return;
    setBusy("condense");
    setMessage("");
    setTranslateProgress("");

    try {
      const result = await runProfileCondense({
        resume,
        activeLocalConfig,
        template: cvTemplate,
        activeLang,
        targetPages: condenseTarget,
        jobTitle: jobTarget.jobTitle,
        onProgress: (txt) => setTranslateProgress(txt)
      });
      if (result.changedFieldsCount > 0) {
        applyCondensedProfile(
          result.profile,
          `Ringkas CV agar muat ${condenseTarget} hal. A4`
        );
      }
      setMessage(
        result.changedFieldsCount > 0
          ? `CV diringkas (${result.providerLabel}): ${result.beforeEstimate.fillPercent}% -> ${result.afterEstimate.fillPercent}% (~${result.afterEstimate.estimatedPages} hal. A4). Kamu bisa Ctrl+Z atau klik Urungkan jika ingin membatalkan.`
          : "Teks CV sudah cukup ringkas. Pilih gaya ATS Padat jika ingin margin dan jarak baris lebih rapat."
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Gagal meringkas CV agar muat A4.");
    } finally {
      setBusy("");
      setTranslateProgress("");
    }
  };

  return (
    <SectionCard
      overflowVisible
      title="Unduh CV"
      description="Pilih gaya tata letak, bahasa, lalu unduh berkas langsung di perangkatmu."
      accent="clay"
      icon={<Export size={20} weight="duotone" />}
    >
      <div className="grid gap-5">
        <LiveAtsBar compact />

        {/* Format & Bahasa Dokumen (Ringkas Terpadu) */}
        <div className="rounded-xl border border-[#D9CEBC] bg-white p-4 sm:p-5 grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-start gap-2.5">
              <span
                aria-hidden="true"
                className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-[#DFC25A] bg-[#FFF0A8] text-[#4A3A2E]"
              >
                <Layout size={18} weight="duotone" />
              </span>
              <div>
                <h3 className="text-sm font-bold text-[#251813]">Format &amp; Bahasa Dokumen</h3>
                <p className="text-xs text-[#59483F] mt-0.5">
                  Semua gaya memakai layout 1 kolom rapi tanpa tabel.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded-lg border border-[#DFC25A] bg-[#FFF8DF] px-2.5 py-1 text-xs font-bold text-[#4A3A2E]">
                {activeTemplateMeta.label}
              </span>
              <span className="rounded-lg border border-[#9FD499] bg-[#DFF5DA] px-2.5 py-1 text-xs font-bold text-[#144C32]">
                {activeLang === "id" ? "Indonesia" : "English"}
              </span>
            </div>
          </div>

          <div className="grid gap-3.5 sm:grid-cols-2">
            {/* Gaya Tata Letak */}
            <div className="grid gap-2">
              <p className="text-xs font-bold uppercase tracking-wider text-[#59483F]">Gaya Tata Letak</p>
              <div className="grid gap-2 grid-cols-2" role="radiogroup" aria-label="Pilih jenis tata letak ATS">
                {TEMPLATE_OPTIONS.map((opt) => {
                  const selected = cvTemplate === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      title={opt.hint}
                      onClick={() => setCvTemplate(opt.value)}
                      className={`text-left rounded-xl p-2.5 transition-all cursor-pointer min-h-[44px] flex flex-col justify-between ${
                        selected
                          ? "border-2 border-[#251813] bg-[#FFF8DF] shadow-[2px_3px_0_rgba(37,24,19,0.12)]"
                          : "border border-[#D9CEBC] bg-[#FFFDF8] hover:border-[#251813]/40"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <span className="text-[#251813]">{opt.icon}</span>
                        <span className="text-[10px] font-bold text-[#59483F]">{opt.badge}</span>
                      </div>
                      <p className="text-xs font-bold text-[#251813] leading-tight">{opt.label}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Bahasa Dokumen */}
            <div className="grid gap-2">
              <p className="text-xs font-bold uppercase tracking-wider text-[#59483F]">Bahasa Dokumen</p>
              <div className="grid gap-2 grid-cols-3">
                {LANGUAGE_OPTIONS.map((opt) => {
                  const selected = cvLanguage === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      title={opt.hint}
                      onClick={() => setCvLanguage(opt.value)}
                      aria-pressed={selected}
                      className={`text-left rounded-xl p-2.5 transition-all cursor-pointer min-h-[44px] flex flex-col justify-between ${
                        selected
                          ? "border-2 border-[#251813] bg-[#FFF8DF] shadow-[2px_3px_0_rgba(37,24,19,0.12)]"
                          : "border border-[#D9CEBC] bg-[#FFFDF8] hover:border-[#251813]/40"
                      }`}
                    >
                      <span className="text-[#124959] mb-1">
                        <Translate size={15} weight="duotone" aria-hidden="true" />
                      </span>
                      <p className="text-xs font-bold text-[#251813] leading-tight">{opt.label}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Kontrol Pas Foto (khusus gaya ATS Korporat) */}
          {isCorporate && resume.contact.photoDataUrl ? (
            <div className="rounded-xl border border-[#D9CEBC] bg-[#FAF5E8] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-[#251813] cursor-pointer min-h-[44px]">
                <input
                  type="checkbox"
                  checked={Boolean(resume.contact.showPhoto)}
                  onChange={(event) => setShowPhoto(event.target.checked)}
                  className="checkbox checkbox-sm border-[#251813]/40 checked:bg-[#1F6B57] checked:border-[#1F6B57]"
                />
                <span>Sertakan pas foto profil di PDF, Gambar (PNG/JPG), dan Word</span>
              </label>
              <Link
                href="/master-cv"
                onClick={() => setActiveMasterTab("contact")}
                className="text-xs font-bold text-[#1F6B57] hover:underline shrink-0"
              >
                Ganti foto
              </Link>
            </div>
          ) : isCorporate ? (
            <div className="rounded-xl border border-dashed border-[#C2B49E] bg-[#FAF5E8]/60 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-[#4E3E36]">
                Gaya ATS Korporat mendukung pas foto 3:4 di kanan atas.
              </span>
              <Link
                href="/master-cv"
                onClick={() => setActiveMasterTab("contact")}
                className="inline-flex min-h-[36px] items-center rounded-lg border border-[#C2B49E] bg-white px-3 text-xs font-bold text-[#1F6B57] hover:bg-[#FFF8DF] transition-colors shrink-0"
              >
                Unggah Pas Foto
              </Link>
            </div>
          ) : resume.contact.photoDataUrl ? (
            <div className="rounded-xl border border-[#DFC25A] bg-[#FFF8DF] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#4A3A2E]">
              <span className="font-semibold leading-snug">
                Pas foto tersimpan hanya tampil pada gaya ATS Korporat.
              </span>
              <button
                type="button"
                onClick={() => setCvTemplate("modern_corporate")}
                className="min-h-[40px] rounded-lg border border-[#251813]/40 bg-white px-3 text-xs font-bold text-[#251813] hover:bg-[#FFF0A8] transition-colors cursor-pointer shrink-0"
              >
                Pakai ATS Korporat
              </button>
            </div>
          ) : null}

          {/* Kontrol Terjemahan Full-Content 2 Arah (tampil saat mode terjemahan aktif) */}
          {cvLanguage !== "auto" || isTranslatedView || Boolean(preTranslationBackup) ? (
            <div className="rounded-xl border border-[#94D1DF] card-tint-sky p-3.5 sm:p-4 grid gap-3">
              <label className="flex items-center gap-2.5 cursor-pointer min-h-[40px]">
                <input
                  type="checkbox"
                  checked={autoTranslateContent}
                  onChange={(event) => setAutoTranslateContent(event.target.checked)}
                  className="checkbox checkbox-sm border-[#124959]/50 checked:bg-[#1F6B57] checked:border-[#1F6B57]"
                />
                <span className="text-xs sm:text-sm font-semibold text-[#124959]">
                  Terjemahkan seluruh isi CV saat mode Indonesia atau English dipilih
                </span>
              </label>

              {translationAudit || translationStatus === "translating" ? (
                <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                  {translationStatus === "translating" ? (
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#94D1DF] bg-white px-2.5 py-1 text-[#124959]">
                      <ArrowsClockwise size={14} className="animate-spin" aria-hidden="true" />
                      <span>Menerjemahkan seluruh isi CV via API...</span>
                    </span>
                  ) : translationAudit ? (
                    <>
                      <span className="inline-flex items-center gap-1 rounded-lg border border-[#9FD499] bg-white px-2.5 py-1 text-[#144C32]">
                        <CheckCircle size={14} weight="fill" aria-hidden="true" />
                        <span>
                          {translationSourceLabel ? `${translationSourceLabel} · ` : ""}
                          {translationAudit.fullyTranslatedCount}/{translationAudit.totalFields} bagian penuh
                        </span>
                      </span>
                      {translationAudit.partialCount > 0 ? (
                        <span className="inline-flex items-center gap-1 rounded-lg border border-[#DFC25A] bg-[#FFF0A8] px-2.5 py-1 text-[#4A3A2E]">
                          <WarningCircle size={14} weight="duotone" aria-hidden="true" />
                          <span>{translationAudit.partialCount} bagian perlu dicek</span>
                        </span>
                      ) : null}
                    </>
                  ) : null}
                </div>
              ) : null}

              {!document.isEmpty ? (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {isTranslatedView || Boolean(preTranslationBackup) ? (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => setCompareOpen(true)}
                      className="min-h-[44px] text-xs gap-1.5"
                    >
                      <ArrowsSplit size={15} weight="bold" aria-hidden="true" />
                      <span>Buka Teks Asli &amp; Sunting Terjemahan</span>
                    </Button>
                  ) : null}

                  {autoTranslateContent && (cvLanguage !== "auto" || Boolean(activeLocalConfig)) ? (
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={Boolean(busy) || translationStatus === "translating"}
                      onClick={handleAiTranslatePolish}
                      className="min-h-[44px] text-xs gap-1.5"
                    >
                      <ShieldCheck size={15} weight="duotone" aria-hidden="true" />
                      <span>
                        {busy === "translate" || translationStatus === "translating"
                          ? translateProgress || "Menerjemahkan via API..."
                          : activeLocalConfig
                          ? `Perhalus dengan AI (${activeLocalConfig.modelId})`
                          : "Terjemahkan Ulang via API (Tanpa PII)"}
                      </span>
                    </Button>
                  ) : null}

                  {isTranslatedView ? (
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={Boolean(busy)}
                      onClick={() => {
                        applyTranslationToEditor(activeLang);
                        setMessage(
                          `Seluruh isi CV versi ${
                            activeLang === "en" ? "English" : "Bahasa Indonesia"
                          } telah disalin ke formulir Langkah 1 (cadangan teks asli otomatis disimpan).`
                        );
                      }}
                      className="min-h-[44px] text-xs gap-1.5"
                    >
                      <ArrowsClockwise size={15} weight="duotone" aria-hidden="true" />
                      <span>
                        Salin Hasil {activeLang === "en" ? "English" : "Indonesia"} ke Editor
                      </span>
                    </Button>
                  ) : null}

                  {preTranslationBackup ? (
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => {
                        restorePreTranslationBackup();
                        setMessage("Teks asli CV sebelum disalin berhasil dikembalikan ke formulir Langkah 1.");
                      }}
                      className="min-h-[44px] text-xs gap-1.5"
                    >
                      <ArrowCounterClockwise size={15} weight="bold" aria-hidden="true" />
                      <span>Kembalikan Teks Asli</span>
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Status Bar Ringkas Asisten AI untuk Terjemahan */}
        <LocalAiControlPanel mode="bar" contextLabel="Terjemahan 2 Arah" />

        {/* Guardrail Pemeriksaan Sebelum Unduh (muncul hanya jika ada temuan nyata) */}
        {preExportWarnings.length > 0 ? (
          <div
            role="status"
            className="rounded-xl border border-[#DFC25A] bg-[#FFF8DF] p-4 grid gap-2.5"
          >
            <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-[#251813]">
              <WarningCircle size={18} weight="duotone" className="shrink-0 text-[#4A3A2E]" aria-hidden="true" />
              <span>Cek cepat sebelum unduh ({preExportWarnings.length} temuan)</span>
            </div>
            <div className="grid gap-2">
              {preExportWarnings.map((warn) => (
                <div
                  key={warn.id}
                  className={`rounded-lg border px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs ${
                    warn.severity === "error"
                      ? "border-[#E9A590] bg-[#FFE3D8] text-[#7B1F14]"
                      : "border-[#DFC25A] bg-white text-[#4A3A2E]"
                  }`}
                >
                  <span className="font-semibold leading-relaxed">{warn.message}</span>
                  {warn.actionKind === "sort_experience" ? (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={sortExperiencesChronologically}
                      className="gap-1.5 text-xs shrink-0"
                    >
                      <SortDescending size={14} weight="bold" aria-hidden="true" />
                      <span>Urutkan Terbaru di Atas</span>
                    </Button>
                  ) : warn.actionKind === "goto_editor" ? (
                    <Link
                      href="/master-cv"
                      className="inline-flex items-center min-h-[44px] rounded-xl border border-[#C2B49E] bg-white px-3 text-xs font-bold text-[#251813] hover:bg-[#FFF0A8] transition-colors shrink-0"
                    >
                      Perbaiki di Langkah 1
                    </Link>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {/* Unduh Berkas CV (Dropdown Format + Tombol Utama) */}
        {document.isEmpty ? (
          <div className="rounded-xl border border-[#E9A590] bg-[#FFE3D8] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-[#7B1F14]">Data CV masih kosong</p>
              <p className="text-xs text-[#7B1F14] mt-0.5">
                Isi nama dan minimal satu bagian CV di Langkah 1.
              </p>
            </div>
            <Link
              href="/master-cv"
              className="btn doodle-btn shrink-0 bg-[#1F6B57] text-white border-2 border-[#251813] hover:bg-[#154538] px-4 py-2 text-xs sm:text-sm font-bold"
            >
              Isi Data CV
            </Link>
          </div>
        ) : (
          <div className="rounded-2xl border-2 border-[#251813] bg-white p-4 sm:p-5 shadow-[3px_4px_0_rgba(37,24,19,0.12)] grid gap-4">
            {/* Status Kesiapan Dokumen */}
            <div className="rounded-xl border border-[#9FD499] bg-[#DFF5DA] px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-start gap-2.5 min-w-0">
                <SealCheck size={19} weight="duotone" className="text-[#144C32] shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-bold text-[#144C32]">
                    Siap diunduh (~{pageInfo.estimatedPages} hal. A4 &middot;{" "}
                    {isCorporate ? "Multi-halaman didukung" : `${pageInfo.fillPercent}% dari 1 hal.`} &middot;{" "}
                    {activeTemplateMeta.label})
                  </p>
                </div>
              </div>
              {showCondenseBtn ? (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={Boolean(busy)}
                  onClick={handleCondenseFromExport}
                  className="min-h-[40px] text-xs gap-1.5 shrink-0"
                >
                  <ArrowsInLineVertical size={15} weight="bold" aria-hidden="true" />
                  <span>
                    {busy === "condense"
                      ? translateProgress || "Meringkas CV..."
                      : `Ringkas AI agar Muat ${condenseTarget} Hal.`}
                  </span>
                </Button>
              ) : null}
            </div>

            {/* Pemilih Format Dropdown + Tombol Unduh Utama */}
            <div className="grid gap-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-wider text-[#59483F]">
                  Pilih Format Berkas
                </p>
                <span className="text-[11px] font-semibold text-[#59483F]">
                  {selectedMeta.tag}
                </span>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <div ref={dropdownRef} className="relative flex-1 min-w-0">
                  <button
                    type="button"
                    aria-haspopup="listbox"
                    aria-expanded={formatMenuOpen}
                    onClick={() => setFormatMenuOpen((prev) => !prev)}
                    className="flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl border-2 border-[#C2B49E] bg-[#FFFDF8] px-3.5 py-2 text-left hover:border-[#251813] transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-[#251813] px-2 text-[11px] font-black ${selectedMeta.tintClass}`}
                      >
                        {selectedMeta.icon}
                        <span>{selectedMeta.shortBadge}</span>
                      </span>
                      <span className="text-sm font-bold text-[#251813] truncate">
                        {selectedMeta.label}
                      </span>
                    </span>
                    <CaretDown
                      size={16}
                      weight="bold"
                      className={`text-[#4E3E36] shrink-0 transition-transform duration-150 ${
                        formatMenuOpen ? "rotate-180" : ""
                      }`}
                      aria-hidden="true"
                    />
                  </button>

                  {formatMenuOpen ? (
                    <div
                      role="listbox"
                      aria-label="Pilihan format berkas CV"
                      className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 rounded-xl border-2 border-[#251813] bg-white p-1.5 shadow-[3px_4px_0_rgba(37,24,19,0.16)] grid gap-1.5 max-h-[360px] overflow-y-auto"
                    >
                      {EXPORT_FORMAT_GROUPS.map((group) => (
                        <div key={group.group} className="grid gap-0.5">
                          <p className="px-2.5 pt-1 text-[10.5px] font-extrabold uppercase tracking-wider text-[#59483F]">
                            {group.group}
                          </p>
                          {group.items.map((item) => {
                            const selected = item.value === selectedFormat;
                            return (
                              <button
                                key={item.value}
                                type="button"
                                role="option"
                                aria-selected={selected}
                                onClick={() => {
                                  setSelectedFormat(item.value);
                                  setFormatMenuOpen(false);
                                }}
                                className={`flex min-h-[44px] w-full items-start justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors cursor-pointer ${
                                  selected
                                    ? "bg-[#FFF8DF] ring-1 ring-[#251813]"
                                    : "hover:bg-[#FAF5E8]"
                                }`}
                              >
                                <div className="flex items-start gap-2.5 min-w-0">
                                  <span
                                    className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-[#251813] px-1.5 text-[10.5px] font-black mt-0.5 ${item.tintClass}`}
                                  >
                                    {item.icon}
                                    <span>{item.shortBadge}</span>
                                  </span>
                                  <div className="min-w-0">
                                    <p className="text-xs sm:text-[13px] font-bold text-[#251813] leading-snug">
                                      {item.label}
                                    </p>
                                    <p className="text-[11px] text-[#59483F] leading-snug mt-0.5">
                                      {item.description}
                                    </p>
                                  </div>
                                </div>
                                {selected ? (
                                  <Check size={16} weight="bold" className="text-[#144C32] shrink-0 mt-1" aria-hidden="true" />
                                ) : (
                                  <span className="text-[10.5px] font-semibold text-[#59483F] shrink-0 mt-1">
                                    {item.tag}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>

                <Button
                  type="button"
                  disabled={Boolean(busy) || document.isEmpty}
                  onClick={() => runExport(selectedFormat)}
                  className="min-h-[48px] shrink-0 sm:min-w-[175px] justify-center gap-2"
                >
                  <DownloadSimple size={17} weight="bold" aria-hidden="true" />
                  <span>
                    {busy === selectedFormat ? "Memproses..." : `Unduh ${selectedMeta.shortBadge}`}
                  </span>
                </Button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs text-[#59483F] pt-0.5">
                <p className="break-all">
                  Nama berkas:{" "}
                  <span className="font-mono font-bold text-[#251813]">
                    {atsBaseFileName}.{selectedMeta.ext}
                  </span>
                  {(selectedFormat === "png" || selectedFormat === "jpeg") && pageInfo.estimatedPages > 1
                    ? " (1 gambar per halaman)"
                    : ""}
                </p>
                <p>{selectedMeta.description}</p>
              </div>
            </div>

            {message ? (
              <div
                role="status"
                aria-live="polite"
                className="rounded-xl border border-[#9FD499] bg-[#EEF9EB] px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-[#144C32]"
              >
                {message}
              </div>
            ) : null}
          </div>
        )}

        {/* Simulasi Bacaan ATS (Teks Linear) */}
        {!document.isEmpty ? (
          <div className="rounded-xl border border-[#D9CEBC] bg-white p-3.5 sm:p-4 grid gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs sm:text-sm font-bold text-[#251813]">Simulasi Bacaan ATS (Teks Linear)</p>
                <p className="text-xs text-[#59483F] mt-0.5">
                  Urutan teks mentah persis seperti yang dibaca mesin penyaring ATS.
                </p>
              </div>
              <Button
                type="button"
                variant="secondary"
                aria-expanded={atsPreviewOpen}
                onClick={() => setAtsPreviewOpen((prev) => !prev)}
                className="gap-1.5 text-xs shrink-0"
              >
                <Eye size={15} weight="duotone" aria-hidden="true" />
                <span>{atsPreviewOpen ? "Sembunyikan Simulasi Bacaan ATS" : "Lihat Simulasi Bacaan ATS"}</span>
              </Button>
            </div>

            {atsPreviewOpen ? (
              <div className="grid gap-2 border-t border-[#D9CEBC] pt-3">
                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={handleCopyPlainText}
                    className="gap-1.5 text-xs"
                  >
                    {copiedPlainText ? (
                      <>
                        <Check size={14} weight="bold" aria-hidden="true" />
                        <span>Tersalin</span>
                      </>
                    ) : (
                      <>
                        <Copy size={14} weight="duotone" aria-hidden="true" />
                        <span>Salin Teks Polos</span>
                      </>
                    )}
                  </Button>
                </div>
                <pre className="max-h-72 overflow-auto rounded-lg border border-[#D9CEBC] bg-[#FFFDF8] p-3.5 text-xs leading-relaxed text-[#251813] whitespace-pre-wrap font-mono">
                  {plainTextSnapshot}
                </pre>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
      <TranslationComparePanel open={compareOpen} onClose={() => setCompareOpen(false)} />
    </SectionCard>
  );
};
