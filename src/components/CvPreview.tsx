"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  ArrowsClockwise,
  ArrowsInLineVertical,
  ArrowsOutSimple,
  ArrowsSplit,
  ArrowUUpLeft,
  CaretDown,
  DownloadSimple,
  FileDoc,
  FilePdf,
  FileText,
  FileTxt,
  Image as ImageIcon,
  MagnifyingGlassPlus,
  Translate
} from "@phosphor-icons/react";
import { TranslationComparePanel } from "@/components/TranslationComparePanel";
import { runProfileCondense, runProfileTranslation } from "@/lib/client-ai-actions";
import { exportDocx, exportImage, exportPdf, exportTextFallback } from "@/lib/exporters";
import { useLiveAts } from "@/lib/live-ats";
import { resolveActiveAiConfig } from "@/lib/local-ai/engine";
import {
  buildResumeDocument,
  estimateA4Pages,
  getMissingParts,
  getRecommendedMaxPages
} from "@/lib/resume-document";
import { useCvStore, type MasterTab } from "@/lib/store";
import type { CvLanguage, CvTemplate } from "@/types/resume";

const TEMPLATE_PILLS: Array<{ value: CvTemplate; shortLabel: string; fullTitle: string }> = [
  { value: "compact_centered", shortLabel: "Padat", fullTitle: "ATS Padat (Harvard / Tech, muat 1 halaman)" },
  { value: "classic_editorial", shortLabel: "Standar", fullTitle: "ATS Standar (Klasik Lega untuk umum/korporat)" },
  { value: "executive_left", shortLabel: "Formal", fullTitle: "ATS Formal (Rata kiri Serif 2 baris)" },
  { value: "modern_corporate", shortLabel: "Korporat", fullTitle: "ATS Korporat (Aksen biru, mendukung pas foto & multi-halaman)" }
];

const TEMPLATE_NAMES: Record<CvTemplate, string> = {
  compact_centered: "ATS Padat",
  classic_editorial: "ATS Standar",
  executive_left: "ATS Formal Serif",
  modern_corporate: "ATS Korporat"
};

export const CvPreview = ({
  onOpenModal,
  isModal = false,
  highlightSection
}: {
  onOpenModal?: () => void;
  isModal?: boolean;
  highlightSection?: MasterTab;
}) => {
  const resume = useCvStore((state) => state.resumeProfile);
  const cvLanguage = useCvStore((state) => state.cvLanguage);
  const setCvLanguage = useCvStore((state) => state.setCvLanguage);
  const cvTemplate = useCvStore((state) => state.cvTemplate);
  const setCvTemplate = useCvStore((state) => state.setCvTemplate);
  const autoTranslateContent = useCvStore((state) => state.autoTranslateContent);
  const setAutoTranslateContent = useCvStore((state) => state.setAutoTranslateContent);
  const preTranslationBackup = useCvStore((state) => state.preTranslationBackup);
  const applyTranslationToEditor = useCvStore((state) => state.applyTranslationToEditor);
  const setAiTranslatedProfile = useCvStore((state) => state.setAiTranslatedProfile);
  const translationStatus = useCvStore((state) => state.translationStatus);
  const translationError = useCvStore((state) => state.translationError);
  const setTranslationRuntime = useCvStore((state) => state.setTranslationRuntime);
  const applyCondensedProfile = useCvStore((state) => state.applyCondensedProfile);
  const undoResume = useCvStore((state) => state.undoResume);
  const jobTarget = useCvStore((state) => state.jobTarget);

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
    sourceLang,
    activeLang,
    translatedOverride,
    isTranslatedView,
    translationSourceLabel,
    contentHash,
    translationAudit
  } = useLiveAts();

  const [zoomMode, setZoomMode] = useState<"fit" | "full">("fit");
  const [compareOpen, setCompareOpen] = useState(false);
  const [modalDownloadOpen, setModalDownloadOpen] = useState(false);
  const [downloadBusy, setDownloadBusy] = useState(false);
  const [condenseBusy, setCondenseBusy] = useState(false);
  const [condenseProgress, setCondenseProgress] = useState("");
  const [condenseFeedback, setCondenseFeedback] = useState<{
    kind: "success" | "error";
    text: string;
    suggestAi?: boolean;
  } | null>(null);

  const paperRef = useRef<HTMLDivElement | null>(null);
  const modalDownloadRef = useRef<HTMLDivElement | null>(null);
  const [paperWidth, setPaperWidth] = useState(0);

  useEffect(() => {
    if (!modalDownloadOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (modalDownloadRef.current && !modalDownloadRef.current.contains(event.target as Node)) {
        setModalDownloadOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setModalDownloadOpen(false);
      }
    };
    window.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleEscape, true);
    return () => {
      window.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleEscape, true);
    };
  }, [modalDownloadOpen]);

  useEffect(() => {
    const el = paperRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect?.width ?? 0;
      if (width > 0) setPaperWidth(width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [zoomMode]);

  const document = buildResumeDocument(resume, activeLang, {
    template: cvTemplate,
    translateContent: isTranslatedView,
    translatedOverride
  });
  const pageInfo = estimateA4Pages(document);
  const missing = getMissingParts(resume);

  const isCompact = cvTemplate === "compact_centered";
  const isExecutive = cvTemplate === "executive_left";
  const isCorporate = cvTemplate === "modern_corporate";
  const hasPhoto = Boolean(document.photoDataUrl);
  const recommendedMaxPages = getRecommendedMaxPages(cvTemplate, resume.experienceLevel);
  const showOverflowBanner = !document.isEmpty && pageInfo.estimatedPages > recommendedMaxPages;
  const condenseTarget: 1 | 2 = recommendedMaxPages === 2 ? 2 : 1;
  const pageBreakTopPx =
    zoomMode === "full"
      ? 1018
      : paperWidth > 0
      ? Math.round(paperWidth * 1.4142)
      : 980;

  const handleModalDownload = async (kind: "pdf" | "docx" | "png" | "jpeg" | "txt") => {
    if (document.isEmpty || downloadBusy) return;
    setDownloadBusy(true);
    setModalDownloadOpen(false);
    const opts = {
      template: cvTemplate,
      translateContent: isTranslatedView,
      translatedOverride,
      targetJobTitle: jobTarget.jobTitle
    };
    try {
      if (kind === "pdf") await exportPdf(resume, activeLang, opts);
      else if (kind === "docx") await exportDocx(resume, activeLang, opts);
      else if (kind === "txt") exportTextFallback(resume, activeLang, opts);
      else await exportImage(resume, activeLang, { ...opts, format: kind });
    } finally {
      setDownloadBusy(false);
    }
  };

  const handleRetranslate = async () => {
    if (document.isEmpty || translationStatus === "translating") return;
    setTranslationRuntime({ translationStatus: "translating", translationError: "" });
    try {
      const result = await runProfileTranslation({
        resume,
        targetLang: activeLang,
        activeLocalConfig
      });
      setAiTranslatedProfile(activeLang, result.profile, contentHash, result.providerLabel);
      setTranslationRuntime({ translationStatus: "idle", translationError: "" });
    } catch (err) {
      setTranslationRuntime({
        translationStatus: "error",
        translationError:
          err instanceof Error ? err.message : "Gagal menerjemahkan CV. Coba lagi sebentar."
      });
    }
  };

  const handleCondenseToFit = async () => {
    if (document.isEmpty || condenseBusy) return;
    setCondenseBusy(true);
    setCondenseProgress("");
    setCondenseFeedback(null);
    try {
      const result = await runProfileCondense({
        resume,
        activeLocalConfig,
        template: cvTemplate,
        activeLang,
        targetPages: condenseTarget,
        jobTitle: jobTarget.jobTitle,
        onProgress: (txt) => setCondenseProgress(txt)
      });
      if (result.changedFieldsCount > 0) {
        applyCondensedProfile(
          result.profile,
          `Ringkas CV agar muat ${condenseTarget} hal. A4`
        );
      }
      const stillOver = result.afterEstimate.estimatedPages > condenseTarget;
      setCondenseFeedback({
        kind: "success",
        text:
          result.changedFieldsCount > 0
            ? `Berhasil diringkas (${result.providerLabel}): ${result.beforeEstimate.fillPercent}% -> ${result.afterEstimate.fillPercent}% (~${result.afterEstimate.estimatedPages} hal. A4).`
            : "Teks CV sudah cukup padat. Coba pilih gaya Padat atau kurangi poin yang kurang relevan.",
        suggestAi: result.isDeterministic && stillOver && !activeLocalConfig
      });
    } catch (err) {
      setCondenseFeedback({
        kind: "error",
        text:
          err instanceof Error
            ? err.message
            : "Gagal meringkas CV secara otomatis. Coba lagi atau sunting poin secara manual."
      });
    } finally {
      setCondenseBusy(false);
      setCondenseProgress("");
    }
  };

  return (
    <aside
      className={`surface-card flex flex-col ${
        isModal
          ? "h-full border-0 shadow-none p-2 sm:p-4"
          : "h-full max-h-[calc(100dvh-5.5rem)] p-3.5 sm:p-4"
      }`}
    >
      {/* Header Toolbar */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#D9CEBC] pb-3">
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border-2 border-[#251813] bg-[#FFF0A8] text-[#251813]"
          >
            <FileText size={18} weight="duotone" />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm sm:text-base font-bold text-[#251813]">Lembar CV kamu</h2>
              {!document.isEmpty ? (
                <span className="rounded-md border border-[#D9CEBC] bg-[#FAF5E8] px-2 py-0.5 text-[11px] font-bold text-[#4E3E36]">
                  ~{pageInfo.estimatedPages} hal. A4
                </span>
              ) : null}
            </div>
            <p className="mt-0.5 text-xs text-[#59483F] flex flex-wrap items-center gap-1.5">
              <span>
                {TEMPLATE_NAMES[cvTemplate]} &middot; {activeLang === "id" ? "ID" : "EN"}
              </span>
              {!isModal ? (
                <Link
                  href="/pengaturan#dokumen"
                  prefetch={true}
                  className="font-bold text-[#1F6B57] hover:underline"
                >
                  Ubah
                </Link>
              ) : null}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {isModal ? (
            /* Switcher Jenis Gaya ATS (hanya di Modal luas) */
            <div
              role="group"
              aria-label="Jenis template ATS"
              className="inline-flex rounded-lg border border-[#D9CEBC] bg-[#F3E7C8] p-0.5 text-[11px] font-bold"
            >
              {TEMPLATE_PILLS.map((tpl) => (
                <button
                  key={tpl.value}
                  type="button"
                  title={tpl.fullTitle}
                  onClick={() => setCvTemplate(tpl.value)}
                  aria-pressed={cvTemplate === tpl.value}
                  className={`min-h-[36px] rounded-md px-2.5 transition-colors cursor-pointer ${
                    cvTemplate === tpl.value
                      ? "bg-white text-[#251813] shadow-2xs"
                      : "text-[#4E3E36] hover:text-[#251813]"
                  }`}
                >
                  {tpl.shortLabel}
                </button>
              ))}
            </div>
          ) : null}

          {/* Switcher Bahasa Cepat (selalu tampil di Pratinjau & Modal) */}
          <div
            role="group"
            aria-label="Bahasa CV"
            className="inline-flex rounded-lg border border-[#D9CEBC] bg-[#F3E7C8] p-0.5 text-[11px] font-bold"
          >
            {(["auto", "id", "en"] as CvLanguage[]).map((langOpt) => (
              <button
                key={langOpt}
                type="button"
                title={langOpt === "auto" ? "Gunakan bahasa asli teks CV" : `Terjemahkan ke ${langOpt.toUpperCase()}`}
                onClick={() => setCvLanguage(langOpt)}
                aria-pressed={cvLanguage === langOpt}
                className={`min-h-[36px] rounded-md px-2 transition-colors cursor-pointer ${
                  cvLanguage === langOpt
                    ? "bg-white text-[#251813] shadow-2xs"
                    : "text-[#4E3E36] hover:text-[#251813]"
                }`}
              >
                {langOpt === "auto" ? "Asli" : langOpt.toUpperCase()}
              </button>
            ))}
          </div>

          {/* Kontrol Zoom */}
          <div
            role="group"
            aria-label="Zoom pratinjau"
            className="inline-flex rounded-lg border border-[#D9CEBC] bg-[#F3E7C8] p-0.5 text-[11px] font-bold"
          >
            <button
              type="button"
              onClick={() => setZoomMode("fit")}
              className={`min-h-[36px] rounded-md px-2.5 transition-colors ${
                zoomMode === "fit" ? "bg-white text-[#251813] shadow-2xs" : "text-[#4E3E36]"
              }`}
            >
              Fit
            </button>
            <button
              type="button"
              onClick={() => setZoomMode("full")}
              className={`inline-flex items-center gap-1 min-h-[36px] rounded-md px-2.5 transition-colors ${
                zoomMode === "full" ? "bg-white text-[#251813] shadow-2xs" : "text-[#4E3E36]"
              }`}
            >
              <MagnifyingGlassPlus size={12} weight="bold" aria-hidden="true" />
              <span>100%</span>
            </button>
          </div>

          {onOpenModal && !isModal ? (
            <button
              type="button"
              onClick={onOpenModal}
              className="flex min-h-[36px] items-center gap-1 rounded-lg border border-[#C2B49E] bg-white px-2.5 py-1 text-xs font-bold text-[#251813] hover:bg-[#FFF8DF] transition-colors cursor-pointer"
              title="Buka tampilan layar penuh"
            >
              <ArrowsOutSimple size={13} weight="bold" aria-hidden="true" />
              <span>Perbesar</span>
            </button>
          ) : null}

          {isModal && !document.isEmpty ? (
            <div ref={modalDownloadRef} className="relative">
              <button
                type="button"
                disabled={downloadBusy}
                aria-haspopup="menu"
                aria-expanded={modalDownloadOpen}
                onClick={() => setModalDownloadOpen((prev) => !prev)}
                className="flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#144C32] bg-[#1F6B57] px-2.5 py-1 text-xs font-bold text-white hover:bg-[#154538] transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
                title="Unduh CV dalam PDF, Word, Gambar, atau TXT"
              >
                <DownloadSimple size={14} weight="bold" aria-hidden="true" />
                <span>{downloadBusy ? "Menyimpan..." : "Unduh"}</span>
                <CaretDown
                  size={12}
                  weight="bold"
                  className={`transition-transform duration-150 ${modalDownloadOpen ? "rotate-180" : ""}`}
                  aria-hidden="true"
                />
              </button>

              {modalDownloadOpen ? (
                <div
                  role="menu"
                  aria-label="Pilih format unduhan CV"
                  className="absolute right-0 top-[calc(100%+6px)] z-30 w-52 rounded-xl border-2 border-[#251813] bg-white p-1.5 shadow-[3px_4px_0_rgba(37,24,19,0.16)] grid gap-0.5"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => handleModalDownload("pdf")}
                    className="flex min-h-[40px] w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-bold text-[#251813] hover:bg-[#FFF8DF] transition-colors cursor-pointer"
                  >
                    <FilePdf size={15} weight="duotone" className="text-[#7B1F14] shrink-0" aria-hidden="true" />
                    <span>PDF (A4)</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => handleModalDownload("docx")}
                    className="flex min-h-[40px] w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-bold text-[#251813] hover:bg-[#FFF8DF] transition-colors cursor-pointer"
                  >
                    <FileDoc size={15} weight="duotone" className="text-[#124959] shrink-0" aria-hidden="true" />
                    <span>Word (DOCX)</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => handleModalDownload("png")}
                    className="flex min-h-[40px] w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-bold text-[#251813] hover:bg-[#FFF8DF] transition-colors cursor-pointer"
                  >
                    <ImageIcon size={15} weight="duotone" className="text-[#144C32] shrink-0" aria-hidden="true" />
                    <span>Gambar PNG (HD)</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => handleModalDownload("jpeg")}
                    className="flex min-h-[40px] w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-bold text-[#251813] hover:bg-[#FFF8DF] transition-colors cursor-pointer"
                  >
                    <ImageIcon size={15} weight="duotone" className="text-[#144C32] shrink-0" aria-hidden="true" />
                    <span>Gambar JPG (HD)</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => handleModalDownload("txt")}
                    className="flex min-h-[40px] w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-bold text-[#251813] hover:bg-[#FFF8DF] transition-colors cursor-pointer"
                  >
                    <FileTxt size={15} weight="duotone" className="text-[#4A3A2E] shrink-0" aria-hidden="true" />
                    <span>Teks Polos (TXT)</span>
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {/* Ribbon info terjemahan full-content 2 arah ID <-> EN */}
      {!document.isEmpty && (activeLang !== sourceLang || cvLanguage !== "auto" || Boolean(translatedOverride) || Boolean(preTranslationBackup)) ? (
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#94D1DF] bg-[#ECF9FC] px-3 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1.5 font-bold text-[#124959]">
              {translationStatus === "translating" ? (
                <ArrowsClockwise size={15} className="animate-spin shrink-0" aria-hidden="true" />
              ) : (
                <Translate size={15} weight="duotone" className="shrink-0" aria-hidden="true" />
              )}
              <span>
                {translationStatus === "translating"
                  ? `Menerjemahkan ke ${activeLang === "en" ? "English" : "Bahasa Indonesia"}...`
                  : activeLang === "en"
                  ? isTranslatedView
                    ? `Mode ATS English: ${translationSourceLabel ?? "Siap"}`
                    : "Mode ATS English: hanya judul seksi"
                  : isTranslatedView
                  ? `Mode Indonesia: ${translationSourceLabel ?? "Siap"}`
                  : "Mode Indonesia: hanya judul seksi"}
              </span>
            </span>
            {translationAudit && translationAudit.partialCount > 0 && translationStatus !== "translating" ? (
              <span className="rounded-md border border-[#DFC25A] bg-[#FFF0A8] px-1.5 py-0.5 text-[10.5px] font-bold text-[#4A3A2E]">
                {translationAudit.partialCount} belum penuh
              </span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {isTranslatedView ? (
              <button
                type="button"
                disabled={translationStatus === "translating"}
                onClick={handleRetranslate}
                className="inline-flex items-center gap-1 min-h-[36px] rounded-md border border-[#124959]/40 bg-white px-2.5 py-1 text-[11px] font-bold text-[#124959] hover:bg-[#D6F3FA] transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
              >
                <ArrowsClockwise
                  size={12}
                  weight="bold"
                  className={translationStatus === "translating" ? "animate-spin" : ""}
                  aria-hidden="true"
                />
                <span>Terjemahkan Ulang</span>
              </button>
            ) : null}
            {isTranslatedView || Boolean(preTranslationBackup) ? (
              <button
                type="button"
                onClick={() => setCompareOpen(true)}
                className="inline-flex items-center gap-1 min-h-[36px] rounded-md border border-[#124959]/40 bg-white px-2.5 py-1 text-[11px] font-bold text-[#124959] hover:bg-[#D6F3FA] transition-colors cursor-pointer"
              >
                <ArrowsSplit size={12} weight="bold" aria-hidden="true" />
                <span>Teks Asli vs Translate</span>
              </button>
            ) : null}
            {cvLanguage !== "auto" ? (
              <button
                type="button"
                onClick={() => setAutoTranslateContent(!autoTranslateContent)}
                className="min-h-[36px] rounded-md border border-[#94D1DF] bg-white px-2.5 py-1 text-[11px] font-bold text-[#124959] hover:bg-[#D6F3FA] transition-colors cursor-pointer"
              >
                {autoTranslateContent ? "Pakai Teks Asli" : "Terjemahkan Isi"}
              </button>
            ) : null}
            {isTranslatedView ? (
              <button
                type="button"
                onClick={() => applyTranslationToEditor(activeLang)}
                title={`Salin versi ${activeLang === "en" ? "English" : "Bahasa Indonesia"} ini ke formulir Langkah 1 agar bisa disunting`}
                className="min-h-[36px] rounded-md border border-[#1F6B57]/40 bg-[#DFF5DA] px-2.5 py-1 text-[11px] font-bold text-[#144C32] hover:bg-[#CDECC6] transition-colors cursor-pointer"
              >
                Salin ke Editor
              </button>
            ) : null}
          </div>
          {translationError ? (
            <p role="alert" className="w-full text-[11px] font-semibold text-[#7B1F14]">
              {translationError}
            </p>
          ) : null}
        </div>
      ) : null}

      {/* Peringatan batas halaman A4 + tombol AI Ringkas agar muat kertas */}
      {showOverflowBanner ? (
        <div
          className={`mb-2.5 rounded-xl border px-3 py-2.5 text-xs text-[#251813] grid gap-2 ${
            isCorporate
              ? "border-[#94D1DF] bg-[#ECF9FC]"
              : "border-[#DFC25A] bg-[#FFF0A8]"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p
              className={`font-semibold leading-relaxed ${
                isCorporate ? "text-[#124959]" : "text-[#4A3A2E]"
              }`}
            >
              CV diperkirakan <span className="font-bold">~{pageInfo.estimatedPages} hal. A4</span> ({pageInfo.fillPercent}% dari 1 hal.).{" "}
              {isCorporate
                ? "ATS Korporat mendukung CV multi-halaman, namun 1-2 halaman umumnya paling nyaman dipindai HR."
                : resume.experienceLevel === "fresh_graduate"
                ? "Untuk Fresh Graduate, target ideal adalah 1 halaman A4."
                : "Ringkas kalimat atau pakai gaya Padat agar lebih nyaman dipindai HR."}
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              {!isCorporate && cvTemplate !== "compact_centered" ? (
                <button
                  type="button"
                  onClick={() => setCvTemplate("compact_centered")}
                  className="inline-flex items-center min-h-[44px] rounded-lg border border-[#251813]/40 bg-white px-3 text-xs font-bold text-[#251813] hover:bg-[#FFF8DF] transition-colors cursor-pointer"
                >
                  Pakai Gaya Padat
                </button>
              ) : null}
              <button
                type="button"
                disabled={condenseBusy}
                onClick={handleCondenseToFit}
                className="inline-flex items-center gap-1.5 min-h-[44px] rounded-lg border border-[#144C32] bg-[#1F6B57] px-3 text-xs font-bold text-white hover:bg-[#154538] transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
              >
                <ArrowsInLineVertical size={14} weight="bold" aria-hidden="true" />
                <span>
                  {condenseBusy
                    ? condenseProgress || "Meringkas CV..."
                    : `Ringkas AI (Muat ${condenseTarget} Hal.)`}
                </span>
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {condenseFeedback ? (
        <div
          role={condenseFeedback.kind === "error" ? "alert" : "status"}
          className={`mb-2.5 rounded-xl border px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2 ${
            condenseFeedback.kind === "error"
              ? "border-[#E9A590] bg-[#FFE3D8] text-[#7B1F14] font-semibold"
              : "border-[#9FD499] bg-[#DFF5DA] text-[#144C32] font-semibold"
          }`}
        >
          <span className="leading-relaxed">
            {condenseFeedback.text}{" "}
            {condenseFeedback.suggestAi ? (
              <Link href="/pengaturan#ai" className="underline font-bold">
                Hubungkan Asisten AI untuk peringkasan lebih dalam
              </Link>
            ) : null}
          </span>
          {condenseFeedback.kind === "success" ? (
            <button
              type="button"
              onClick={() => {
                undoResume();
                setCondenseFeedback(null);
              }}
              className="inline-flex items-center gap-1 min-h-[36px] rounded-lg border border-[#144C32]/40 bg-white px-2.5 text-xs font-bold text-[#144C32] hover:bg-[#EEF9EB] cursor-pointer"
            >
              <ArrowUUpLeft size={13} weight="bold" aria-hidden="true" />
              <span>Urungkan</span>
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Frame Kertas CV */}
      <div
        className={`min-h-0 flex-1 overflow-y-auto rounded-xl border border-[#D9CEBC] bg-[#EDE5D5] p-2.5 sm:p-4 ${
          zoomMode === "full" ? "overflow-x-auto" : "overflow-x-hidden"
        }`}
      >
        <div
          ref={paperRef}
          className={`cv-paper relative mx-auto rounded-xs border border-stone-300 bg-white shadow-sm text-black break-words ${
            isExecutive ? "font-serif" : ""
          } ${
            zoomMode === "full"
              ? isCompact
                ? "w-[720px] min-h-[1018px] p-7"
                : "w-[720px] min-h-[1018px] p-10"
              : isCompact
              ? "w-full max-w-[720px] min-h-[760px] p-4 sm:p-6"
              : "w-full max-w-[720px] min-h-[760px] p-5 sm:p-8"
          }`}
        >
          {!document.isEmpty && pageInfo.estimatedPages > 1 ? (
            <div
              aria-hidden="true"
              style={{ top: `${pageBreakTopPx}px` }}
              className={`no-print pointer-events-none absolute inset-x-4 border-t-2 border-dashed ${
                isCorporate ? "border-[#C2B49E]" : "border-[#E86F4D]/70"
              }`}
            >
              <span
                className={`inline-block -translate-y-3 px-2 py-0.5 text-[10px] font-bold rounded ${
                  isCorporate ? "bg-[#FAF5E8] text-[#59483F]" : "bg-[#FFE3D8] text-[#7B1F14]"
                }`}
              >
                {isCorporate
                  ? "Batas Halaman 1 ke 2 (A4) · Multi-halaman normal di ATS Korporat"
                  : "Perkiraan batas akhir Halaman 1 (A4)"}
              </span>
            </div>
          ) : null}

          {document.isEmpty ? (
            <div className="grid place-items-center py-20 text-center font-sans">
              <div className="grid h-12 w-12 place-items-center rounded-xl bg-[#FFF0A8] text-[#251813] mb-3 border-2 border-[#251813]">
                <FileText size={24} weight="duotone" aria-hidden="true" />
              </div>
              <p className="text-base font-bold text-[#251813]">Lembar CV masih kosong</p>
              <p className="mt-1 max-w-xs text-xs leading-relaxed text-[#59483F]">
                Isi data atau impor CV di Langkah 1 untuk melihat pratinjau.
              </p>
            </div>
          ) : (
            <div className="text-[#000000]">
              <header
                className={`rounded transition-colors ${
                  hasPhoto
                    ? `flex items-start justify-between gap-3 text-left ${isExecutive ? "mb-3 border-b-2 border-black pb-2" : "mb-2.5"}`
                    : isExecutive
                    ? "text-left mb-3 border-b-2 border-black pb-2"
                    : isCorporate
                    ? "text-left mb-2.5"
                    : "text-center mb-2.5"
                } ${highlightSection === "contact" ? "bg-[#FFF8DF] py-1.5 px-2 -mx-2 ring-1 ring-[#DFC25A]" : ""}`}
              >
                <div className="min-w-0 flex-1">
                  {document.name ? (
                    <h1
                      className={`font-bold tracking-tight leading-tight ${
                        isCorporate ? "text-[#1D5BA6] uppercase" : "text-black"
                      } ${
                        isCompact ? "text-base sm:text-[19px]" : isExecutive ? "text-xl sm:text-[23px]" : "text-lg sm:text-[22px]"
                      }`}
                    >
                      {document.name}
                    </h1>
                  ) : null}

                  {document.headline ? (
                    <p
                      className={`mt-0.5 font-bold text-black ${
                        isCompact ? "text-[11px] sm:text-[11.5px]" : "text-xs sm:text-[12.5px]"
                      }`}
                    >
                      {document.headline}
                    </p>
                  ) : null}

                  {document.contact ? (
                    <p
                      className={`mt-0.5 text-[#222222] leading-snug ${
                        isCompact ? "text-[9.5px] sm:text-[10px]" : "text-[10.5px] sm:text-[11px]"
                      }`}
                    >
                      {document.contact}
                    </p>
                  ) : null}
                </div>

                {hasPhoto ? (
                  <div className="shrink-0 w-[64px] h-[85px] sm:w-[74px] sm:h-[98px] border border-stone-300 bg-white overflow-hidden">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={document.photoDataUrl}
                      alt="Pas foto CV"
                      width={74}
                      height={98}
                      className="w-full h-full object-cover"
                    />
                  </div>
                ) : null}
              </header>

              {document.sections.map((section) => {
                const isHighlighted = highlightSection === section.sectionKey;
                return (
                  <section
                    key={section.sectionKey}
                    className={`${isCompact ? "mt-2" : "mt-3.5"} rounded transition-colors ${
                      isHighlighted ? "bg-[#FFF8DF]/80 py-1.5 px-2 -mx-2 ring-1 ring-[#DFC25A]" : ""
                    }`}
                  >
                    <div
                      className={`${
                        isCorporate
                          ? "border-y border-[#1D5BA6]/85 py-0.5"
                          : "border-b border-black pb-0.5"
                      } ${isCompact ? "mb-1" : "mb-1.5"}`}
                    >
                      <h2
                        className={`font-bold uppercase tracking-wider ${
                          isCorporate ? "text-[#1D5BA6]" : "text-black"
                        } ${
                          isCompact ? "text-[10.5px] sm:text-[11px]" : "text-[11px] sm:text-[12px]"
                        }`}
                      >
                        {section.heading}
                      </h2>
                    </div>

                    {section.paragraphs.map((paragraph, index) => {
                      const colonIndex = paragraph.indexOf(":");
                      const pSize = isCompact
                        ? "text-[10px] sm:text-[10.5px] leading-[1.3] my-0.5"
                        : "text-[11px] sm:text-[11.5px] leading-[1.4] my-0.5";

                      if (colonIndex > 0 && colonIndex < 38) {
                        const label = paragraph.slice(0, colonIndex);
                        const rest = paragraph.slice(colonIndex + 1);
                        return (
                          <p key={index} className={`${pSize} text-black`}>
                            <span className="font-bold">{label}:</span>
                            <span>{rest}</span>
                          </p>
                        );
                      }

                      return (
                        <p key={index} className={`${pSize} text-black`}>
                          {paragraph}
                        </p>
                      );
                    })}

                    {section.entries.map((entry, index) => {
                      const entryNotes = entry.notes?.length ? entry.notes : entry.note ? [entry.note] : [];
                      const entryTextSize = isCompact
                        ? "text-[10px] sm:text-[10.5px] leading-snug"
                        : "text-[11px] sm:text-[11.5px] leading-snug";
                      const metaSize = isCompact
                        ? "text-[9.5px] sm:text-[10px]"
                        : "text-[10.5px] sm:text-[11px]";
                      const bulletSize = isCompact
                        ? "text-[10px] sm:text-[10.5px] leading-[1.28]"
                        : "text-[11px] sm:text-[11.5px] leading-[1.35]";

                      return (
                        <div key={index} className={isCompact ? "mt-1.5 mb-1" : "mt-2 mb-1.5"}>
                          {isExecutive ? (
                            <>
                              {(entry.titlePrimary || entry.title || entry.meta) && (
                                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                                  {(entry.titlePrimary || entry.title) ? (
                                    <h3 className={`${entryTextSize} font-bold text-black`}>
                                      {entry.titlePrimary || entry.title}
                                    </h3>
                                  ) : null}
                                  {entry.meta ? (
                                    <span className={`${metaSize} font-normal text-black shrink-0 text-right`}>
                                      {entry.meta}
                                    </span>
                                  ) : null}
                                </div>
                              )}
                              {entry.titleSecondary ? (
                                <p className="text-[10.5px] sm:text-[11px] italic text-[#222222] leading-snug">
                                  {entry.titleSecondary}
                                </p>
                              ) : null}
                            </>
                          ) : (
                            (entry.title || entry.meta) && (
                              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                                {entry.title ? (
                                  <h3 className={`${entryTextSize} text-black`}>
                                    {entry.titlePrimary ? (
                                      <>
                                        <span className="font-bold">{entry.titlePrimary}</span>
                                        {entry.titleSecondary ? (
                                          <span className="font-normal"> | {entry.titleSecondary}</span>
                                        ) : null}
                                      </>
                                    ) : (
                                      <span className="font-bold">{entry.title}</span>
                                    )}
                                  </h3>
                                ) : null}
                                {entry.meta ? (
                                  <span className={`${metaSize} font-normal text-black shrink-0 text-right`}>
                                    {entry.meta}
                                  </span>
                                ) : null}
                              </div>
                            )
                          )}

                          {entryNotes.map((noteLine, nIdx) => {
                            const colonIdx = noteLine.indexOf(":");
                            if (colonIdx > 0 && colonIdx < 28) {
                              const label = noteLine.slice(0, colonIdx);
                              const rest = noteLine.slice(colonIdx + 1);
                              return (
                                <p key={nIdx} className={`mt-0.5 ${metaSize} text-[#222222] leading-snug`}>
                                  <span className="font-bold text-black">{label}:</span>
                                  <span>{rest}</span>
                                </p>
                              );
                            }
                            return (
                              <p key={nIdx} className={`mt-0.5 ${metaSize} text-[#222222] leading-snug`}>
                                {noteLine}
                              </p>
                            );
                          })}

                          {entry.bullets.length ? (
                            <ul className={`mt-0.5 list-disc ${isCompact ? "space-y-0 pl-4" : "space-y-0.5 pl-4 sm:pl-5"} ${bulletSize} text-black`}>
                              {entry.bullets.map((bullet, bulletIndex) => (
                                <li key={bulletIndex} className="text-black">
                                  {bullet}
                                </li>
                              ))}
                            </ul>
                          ) : null}
                        </div>
                      );
                    })}
                  </section>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Footer status */}
      <div className="mt-3 pt-2 border-t border-[#D9CEBC]">
        {missing.length ? (
          <p className="text-xs font-semibold text-[#7B1F14] leading-snug">
            <span className="font-bold">Perlu dilengkapi:</span> {missing.join(", ")}.
          </p>
        ) : (
          <p className="text-xs font-semibold text-[#144C32]">
            Lembar CV terisi lengkap ({TEMPLATE_NAMES[cvTemplate]} - {activeLang === "id" ? "Bahasa Indonesia" : "Full ATS English"}), siap diunduh gratis.
          </p>
        )}
      </div>
      <TranslationComparePanel open={compareOpen} onClose={() => setCompareOpen(false)} />
    </aside>
  );
};
