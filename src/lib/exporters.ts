import type { ReactElement, ReactNode } from "react";
import type { CvTemplate, ResumeProfile } from "@/types/resume";
import { buildAtsFileName } from "@/lib/ats/hygiene";
import { DOC_STYLE, buildResumeDocument, type ResumeBuildOptions } from "@/lib/resume-document";
import { compact } from "@/lib/text";

export type ExportFileOptions = ResumeBuildOptions & {
  targetJobTitle?: string;
};

const downloadBlob = (blob: Blob, fileName: string) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};

type PdfMetrics = {
  padV: number;
  padH: number;
  fontFamily: string;
  bodySize: number;
  lineHeight: number;
  nameSize: number;
  headlineSize: number;
  contactSize: number;
  headingSize: number;
  entrySize: number;
  metaSize: number;
  noteSize: number;
  sectionTop: number;
  headingBottom: number;
  entryTop: number;
  bulletBottom: number;
  alignHeader: "center" | "left";
  headerDivider: boolean;
  twoTierEntry: boolean;
  accentColor: string;
  doubleSectionRule: boolean;
};

const PDF_TEMPLATE_METRICS: Record<CvTemplate, PdfMetrics> = {
  compact_centered: {
    padV: 28,
    padH: 34,
    fontFamily: DOC_STYLE.pdfFont,
    bodySize: 8.5,
    lineHeight: 1.24,
    nameSize: 16.5,
    headlineSize: 9.2,
    contactSize: 8.3,
    headingSize: 9.2,
    entrySize: 8.7,
    metaSize: 8.3,
    noteSize: 8.2,
    sectionTop: 5,
    headingBottom: 2.5,
    entryTop: 2.5,
    bulletBottom: 1.2,
    alignHeader: "center",
    headerDivider: false,
    twoTierEntry: false,
    accentColor: "#000000",
    doubleSectionRule: false
  },
  classic_editorial: {
    padV: 38,
    padH: 42,
    fontFamily: DOC_STYLE.pdfFont,
    bodySize: 9.5,
    lineHeight: 1.32,
    nameSize: 18,
    headlineSize: 10,
    contactSize: 9,
    headingSize: 10,
    entrySize: 9.5,
    metaSize: 9,
    noteSize: 9,
    sectionTop: 7,
    headingBottom: 4,
    entryTop: 4,
    bulletBottom: 2,
    alignHeader: "center",
    headerDivider: false,
    twoTierEntry: false,
    accentColor: "#000000",
    doubleSectionRule: false
  },
  executive_left: {
    padV: 42,
    padH: 46,
    fontFamily: DOC_STYLE.pdfSerifFont,
    bodySize: 9.5,
    lineHeight: 1.34,
    nameSize: 19,
    headlineSize: 10,
    contactSize: 9,
    headingSize: 10,
    entrySize: 9.5,
    metaSize: 9,
    noteSize: 9,
    sectionTop: 8,
    headingBottom: 4,
    entryTop: 4.5,
    bulletBottom: 2.2,
    alignHeader: "left",
    headerDivider: true,
    twoTierEntry: true,
    accentColor: "#000000",
    doubleSectionRule: false
  },
  modern_corporate: {
    padV: 36,
    padH: 42,
    fontFamily: DOC_STYLE.pdfFont,
    bodySize: 9.5,
    lineHeight: 1.32,
    nameSize: 18,
    headlineSize: 10.5,
    contactSize: 8.8,
    headingSize: 10,
    entrySize: 9.5,
    metaSize: 9,
    noteSize: 9,
    sectionTop: 8,
    headingBottom: 4,
    entryTop: 4,
    bulletBottom: 2,
    alignHeader: "left",
    headerDivider: false,
    twoTierEntry: false,
    accentColor: "#1D5BA6",
    doubleSectionRule: true
  }
};

const parseDataUrlImage = (dataUrl?: string): { data: Uint8Array; type: "jpg" | "png" } | null => {
  const clean = (dataUrl ?? "").trim();
  const match = clean.match(/^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) return null;
  const rawFormat = match[1].toLowerCase();
  const type: "jpg" | "png" = rawFormat === "png" ? "png" : "jpg";
  const base64 = match[2];

  if (typeof atob === "function") {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return { data: bytes, type };
  }

  return { data: new Uint8Array(Buffer.from(base64, "base64")), type };
};

/**
 * Teks polos ATS standar. Dipakai untuk tombol TXT dan pengecekan parsing linear.
 */
export const buildPlainTextResume = (
  resume: ResumeProfile,
  lang: "id" | "en" = "id",
  options?: ResumeBuildOptions
) => {
  const document = buildResumeDocument(resume, lang, options);
  const blocks: string[] = [];

  const header = compact([document.name, document.headline, document.contact]);
  if (header.length) blocks.push(header.join("\n"));

  document.sections.forEach((section) => {
    const lines: string[] = [section.heading.toUpperCase()];
    lines.push(...section.paragraphs);

    section.entries.forEach((entry) => {
      if (entry.title && entry.meta) {
        lines.push(`${entry.title}    ${entry.meta}`);
      } else if (entry.title) {
        lines.push(entry.title);
      } else if (entry.meta) {
        lines.push(entry.meta);
      }

      const entryNotes = entry.notes?.length ? entry.notes : entry.note ? [entry.note] : [];
      entryNotes.forEach((n) => lines.push(`  ${n}`));
      entry.bullets.forEach((bullet) => lines.push(`  * ${bullet}`));
    });

    blocks.push(lines.join("\n"));
  });

  return `${blocks.join("\n\n")}\n`;
};

/**
 * Pembuat dokumen PDF berstandar ATS (100% linear satu kolom, teks murni bisa diseleksi, tanpa tabel/ikon).
 */
export const buildPdfDocument = async (
  resume: ResumeProfile,
  lang: "id" | "en" = "id",
  options?: ResumeBuildOptions
): Promise<ReactElement> => {
  const React = await import("react");
  const { Document, Image, Page, Text, View, StyleSheet } = await import("@react-pdf/renderer");
  const document = buildResumeDocument(resume, lang, options);
  const m = PDF_TEMPLATE_METRICS[document.template];
  const hasPhoto = Boolean(document.photoDataUrl);
  const headerAlign: "left" | "center" = hasPhoto ? "left" : m.alignHeader;

  const el = (type: unknown, props: Record<string, unknown> | null, ...children: ReactNode[]) =>
    React.createElement(type as never, props as never, ...children);

  const styles = StyleSheet.create({
    page: {
      paddingTop: m.padV,
      paddingBottom: m.padV,
      paddingLeft: m.padH,
      paddingRight: m.padH,
      fontSize: m.bodySize,
      fontFamily: m.fontFamily,
      color: "#000000",
      lineHeight: m.lineHeight
    },
    header: {
      textAlign: headerAlign,
      marginBottom: m.headerDivider ? 8 : m.padV <= 30 ? 5 : 8,
      ...(m.headerDivider
        ? {
            borderBottomWidth: 1.1,
            borderBottomColor: "#000000",
            paddingBottom: 6
          }
        : {})
    },
    headerWithPhoto: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "flex-start",
      marginBottom: m.headerDivider ? 8 : m.padV <= 30 ? 5 : 8,
      ...(m.headerDivider
        ? {
            borderBottomWidth: 1.1,
            borderBottomColor: "#000000",
            paddingBottom: 6
          }
        : {})
    },
    headerTextCol: {
      flex: 1,
      paddingRight: 14,
      textAlign: "left"
    },
    photoBox: {
      width: 66,
      height: 88,
      objectFit: "cover",
      borderWidth: 0.6,
      borderColor: "#CCCCCC"
    },
    name: {
      fontSize: m.nameSize,
      lineHeight: 1.22,
      fontWeight: 700,
      textAlign: headerAlign,
      color: m.accentColor,
      marginBottom: m.padV <= 30 ? 3 : 4
    },
    headline: {
      fontSize: m.headlineSize,
      lineHeight: 1.28,
      fontWeight: 700,
      textAlign: headerAlign,
      color: "#000000",
      marginBottom: m.padV <= 30 ? 2.5 : 3.5
    },
    contact: {
      fontSize: m.contactSize,
      lineHeight: 1.3,
      textAlign: headerAlign,
      color: "#222222",
      marginBottom: 1.5
    },
    section: {
      marginTop: m.sectionTop
    },
    headingRow: {
      borderBottomWidth: 0.8,
      borderBottomColor: m.accentColor,
      paddingBottom: 2,
      ...(m.doubleSectionRule
        ? {
            borderTopWidth: 0.8,
            borderTopColor: m.accentColor,
            paddingTop: 2.5
          }
        : {}),
      marginBottom: m.headingBottom
    },
    heading: {
      fontSize: m.headingSize,
      lineHeight: 1.25,
      fontWeight: 700,
      letterSpacing: 0.35,
      textTransform: "uppercase",
      color: m.accentColor
    },
    entryRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "flex-start",
      marginTop: m.entryTop,
      marginBottom: 1.5
    },
    entryTitle: {
      fontSize: m.entrySize,
      lineHeight: m.lineHeight,
      color: "#000000",
      marginTop: m.entryTop,
      marginBottom: 1.5
    },
    entryTitleInRow: {
      flex: 1,
      fontSize: m.entrySize,
      lineHeight: m.lineHeight,
      color: "#000000",
      paddingRight: 8
    },
    entryTitleBold: {
      fontWeight: 700,
      color: "#000000"
    },
    entryTitleRegular: {
      fontWeight: 400,
      color: "#000000"
    },
    entrySecondaryLine: {
      fontSize: m.noteSize,
      lineHeight: m.lineHeight,
      fontStyle: "italic",
      color: "#222222",
      marginBottom: 1.5
    },
    entryMeta: {
      fontSize: m.metaSize,
      lineHeight: m.lineHeight,
      color: "#000000",
      textAlign: "right"
    },
    metaOnly: {
      fontSize: m.metaSize,
      lineHeight: m.lineHeight,
      color: "#222222",
      marginBottom: 1.5
    },
    paragraph: {
      fontSize: m.bodySize,
      lineHeight: m.lineHeight,
      color: "#000000",
      marginBottom: m.padV <= 30 ? 1.5 : 2.5
    },
    boldLabel: {
      fontWeight: 700,
      color: "#000000"
    },
    bulletRow: {
      flexDirection: "row",
      marginBottom: m.bulletBottom,
      paddingLeft: m.padV <= 30 ? 8 : 10
    },
    bulletDot: {
      width: 8,
      fontSize: m.bodySize,
      lineHeight: m.lineHeight,
      color: "#000000"
    },
    bulletText: {
      flex: 1,
      fontSize: m.bodySize,
      lineHeight: m.lineHeight,
      color: "#000000"
    },
    note: {
      fontSize: m.noteSize,
      lineHeight: m.lineHeight,
      color: "#222222",
      marginBottom: 1.5
    }
  });

  const children: ReactElement[] = [];

  if (document.name || document.headline || document.contact || hasPhoto) {
    const headerBlocks: ReactElement[] = [];
    if (document.name) headerBlocks.push(el(Text, { key: "name", style: styles.name }, document.name));
    if (document.headline) headerBlocks.push(el(Text, { key: "headline", style: styles.headline }, document.headline));
    if (document.contact) headerBlocks.push(el(Text, { key: "contact", style: styles.contact }, document.contact));

    if (hasPhoto) {
      children.push(
        el(
          View,
          { key: "header", style: styles.headerWithPhoto },
          el(View, { style: styles.headerTextCol }, ...headerBlocks),
          el(Image, { src: document.photoDataUrl, style: styles.photoBox })
        )
      );
    } else {
      children.push(el(View, { key: "header", style: styles.header }, ...headerBlocks));
    }
  }

  document.sections.forEach((section, sectionIndex) => {
    const blocks: ReactElement[] = [
      el(View, { key: "heading-row", style: styles.headingRow }, el(Text, { style: styles.heading }, section.heading))
    ];

    section.paragraphs.forEach((paragraph, index) => {
      const colonIndex = paragraph.indexOf(":");
      if (colonIndex > 0 && colonIndex < 38) {
        const label = paragraph.slice(0, colonIndex);
        const rest = paragraph.slice(colonIndex + 1);
        blocks.push(
          el(
            Text,
            { key: `paragraph-${index}`, style: styles.paragraph },
            el(Text, { style: styles.boldLabel }, `${label}:`),
            rest
          )
        );
      } else {
        blocks.push(el(Text, { key: `paragraph-${index}`, style: styles.paragraph }, paragraph));
      }
    });

    section.entries.forEach((entry, entryIndex) => {
      if (m.twoTierEntry) {
        const primaryLabel = entry.titlePrimary || entry.title;
        if (primaryLabel && entry.meta) {
          blocks.push(
            el(
              View,
              { key: `entry-${entryIndex}`, style: styles.entryRow },
              el(Text, { style: [styles.entryTitleInRow, styles.entryTitleBold] }, primaryLabel),
              el(Text, { style: styles.entryMeta }, entry.meta)
            )
          );
        } else if (primaryLabel) {
          blocks.push(
            el(Text, { key: `entry-${entryIndex}`, style: [styles.entryTitle, styles.entryTitleBold] }, primaryLabel)
          );
        } else if (entry.meta) {
          blocks.push(el(Text, { key: `entry-${entryIndex}`, style: styles.metaOnly }, entry.meta));
        }

        if (entry.titleSecondary) {
          blocks.push(
            el(Text, { key: `entry-sec-${entryIndex}`, style: styles.entrySecondaryLine }, entry.titleSecondary)
          );
        }
      } else {
        const titleChildren: ReactNode[] = entry.titlePrimary
          ? [
              el(Text, { key: "tp", style: styles.entryTitleBold }, entry.titlePrimary),
              ...(entry.titleSecondary
                ? [el(Text, { key: "ts", style: styles.entryTitleRegular }, ` | ${entry.titleSecondary}`)]
                : [])
            ]
          : [entry.title];

        if (entry.title && entry.meta) {
          blocks.push(
            el(
              View,
              { key: `entry-${entryIndex}`, style: styles.entryRow },
              el(Text, { style: styles.entryTitleInRow }, ...titleChildren),
              el(Text, { style: styles.entryMeta }, entry.meta)
            )
          );
        } else if (entry.title) {
          blocks.push(el(Text, { key: `entry-${entryIndex}`, style: styles.entryTitle }, ...titleChildren));
        } else if (entry.meta) {
          blocks.push(el(Text, { key: `entry-${entryIndex}`, style: styles.metaOnly }, entry.meta));
        }
      }

      const entryNotes = entry.notes?.length ? entry.notes : entry.note ? [entry.note] : [];
      entryNotes.forEach((noteLine, noteIndex) => {
        const colonIdx = noteLine.indexOf(":");
        if (colonIdx > 0 && colonIdx < 28) {
          const label = noteLine.slice(0, colonIdx);
          const rest = noteLine.slice(colonIdx + 1);
          blocks.push(
            el(
              Text,
              { key: `note-${entryIndex}-${noteIndex}`, style: styles.note },
              el(Text, { style: styles.boldLabel }, `${label}:`),
              rest
            )
          );
        } else {
          blocks.push(el(Text, { key: `note-${entryIndex}-${noteIndex}`, style: styles.note }, noteLine));
        }
      });

      entry.bullets.forEach((bullet, bulletIndex) => {
        blocks.push(
          el(
            View,
            { key: `bullet-${entryIndex}-${bulletIndex}`, style: styles.bulletRow },
            el(Text, { style: styles.bulletDot }, "•"),
            el(Text, { style: styles.bulletText }, bullet)
          )
        );
      });
    });

    children.push(el(View, { key: `section-${sectionIndex}`, style: styles.section }, ...blocks));
  });

  return el(
    Document,
    {
      title: document.name ? `CV ${document.name}` : "CV",
      author: document.name,
      subject: "Curriculum Vitae",
      keywords: "CV, ATS resume, curriculum vitae",
      creator: "Aris CV"
    },
    el(Page, { size: "A4", style: styles.page }, ...children)
  );
};

/**
 * Pembuat dokumen Microsoft Word (DOCX) berstandar ATS (Heading semantik, tanpa tabel, 1 kolom linear).
 */
export const buildDocxDocument = async (
  resume: ResumeProfile,
  lang: "id" | "en" = "id",
  options?: ResumeBuildOptions
) => {
  const {
    AlignmentType,
    BorderStyle,
    Document,
    HeadingLevel,
    HorizontalPositionAlign,
    HorizontalPositionRelativeFrom,
    ImageRun,
    Paragraph,
    Tab,
    TabStopType,
    TextRun,
    TextWrappingSide,
    TextWrappingType,
    VerticalPositionAlign,
    VerticalPositionRelativeFrom
  } = await import("docx");
  const document = buildResumeDocument(resume, lang, options);
  const template = document.template;
  const isCompact = template === "compact_centered";
  const isExecutive = template === "executive_left";
  const isCorporate = template === "modern_corporate";
  const parsedPhoto = parseDataUrlImage(document.photoDataUrl);
  const hasPhoto = Boolean(parsedPhoto);

  const margin = Math.round((isCompact ? 0.44 : isExecutive ? 0.62 : 0.58) * 1440);
  const contentWidth = 11906 - margin * 2;
  const font = isExecutive ? DOC_STYLE.docxSerifFont : DOC_STYLE.docxFont;
  const alignment = isExecutive || isCorporate || hasPhoto ? AlignmentType.LEFT : AlignmentType.CENTER;
  const accentHex = isCorporate ? "1D5BA6" : "000000";

  const nameSz = isCompact ? 34 : isExecutive ? 38 : 36;
  const headlineSz = isCompact ? 18 : 21;
  const contactSz = isCompact ? 17 : 19;
  const headingSz = isCompact ? 18 : 20;
  const entrySz = isCompact ? 18 : 20;
  const bodySz = isCompact ? 17 : 19;
  const noteSz = isCompact ? 17 : 18;

  const photoImageRun = parsedPhoto
    ? new ImageRun({
        data: parsedPhoto.data,
        type: parsedPhoto.type,
        transformation: { width: 78, height: 104 },
        altText: {
          name: "Pas Foto CV",
          title: "Pas Foto Profil",
          description: document.name ? `Pas foto ${document.name}` : "Pas foto profil"
        },
        floating: {
          horizontalPosition: {
            relative: HorizontalPositionRelativeFrom.MARGIN,
            align: HorizontalPositionAlign.RIGHT
          },
          verticalPosition: {
            relative: VerticalPositionRelativeFrom.MARGIN,
            align: VerticalPositionAlign.TOP
          },
          wrap: {
            type: TextWrappingType.SQUARE,
            side: TextWrappingSide.LEFT
          },
          margins: {
            left: 160000,
            bottom: 90000
          }
        }
      })
    : null;

  let photoAttached = false;
  const body: InstanceType<typeof Paragraph>[] = [];

  if (document.name) {
    body.push(
      new Paragraph({
        alignment,
        children: [
          new TextRun({ text: document.name, bold: true, size: nameSz, font, color: accentHex }),
          ...(photoImageRun && !photoAttached ? ((photoAttached = true), [photoImageRun]) : [])
        ],
        spacing: { after: isCompact ? 25 : 40 }
      })
    );
  }

  if (document.headline) {
    body.push(
      new Paragraph({
        alignment,
        children: [
          new TextRun({ text: document.headline, bold: true, size: headlineSz, font }),
          ...(photoImageRun && !photoAttached ? ((photoAttached = true), [photoImageRun]) : [])
        ],
        spacing: { after: isCompact ? 25 : 35 }
      })
    );
  }

  if (document.contact) {
    body.push(
      new Paragraph({
        alignment,
        children: [
          new TextRun({ text: document.contact, size: contactSz, font, color: "222222" }),
          ...(photoImageRun && !photoAttached ? ((photoAttached = true), [photoImageRun]) : [])
        ],
        ...(isExecutive
          ? { border: { bottom: { color: "000000", space: 4, style: BorderStyle.SINGLE, size: 10 } } }
          : {}),
        spacing: { after: isCompact ? 80 : 140 }
      })
    );
  } else if (photoImageRun && !photoAttached) {
    photoAttached = true;
    body.push(
      new Paragraph({
        alignment,
        children: [photoImageRun],
        spacing: { after: 60 }
      })
    );
  }

  document.sections.forEach((section) => {
    body.push(
      new Paragraph({
        text: section.heading.toUpperCase(),
        heading: HeadingLevel.HEADING_1,
        border: {
          ...(isCorporate ? { top: { color: accentHex, space: 2, style: BorderStyle.SINGLE, size: 6 } } : {}),
          bottom: { color: accentHex, space: 2, style: BorderStyle.SINGLE, size: 6 }
        },
        spacing: { before: isCompact ? 110 : 160, after: isCompact ? 45 : 70 }
      })
    );

    section.paragraphs.forEach((paragraph) => {
      const colonIndex = paragraph.indexOf(":");
      if (colonIndex > 0 && colonIndex < 38) {
        const label = paragraph.slice(0, colonIndex);
        const rest = paragraph.slice(colonIndex + 1);
        body.push(
          new Paragraph({
            children: [
              new TextRun({ text: `${label}:`, bold: true, size: bodySz, font }),
              new TextRun({ text: rest, size: bodySz, font })
            ],
            spacing: { after: isCompact ? 30 : 45 }
          })
        );
      } else {
        body.push(
          new Paragraph({
            children: [new TextRun({ text: paragraph, size: bodySz, font })],
            spacing: { after: isCompact ? 40 : 65 }
          })
        );
      }
    });

    section.entries.forEach((entry) => {
      const primaryLabel = entry.titlePrimary || entry.title;
      if (isExecutive) {
        if (primaryLabel && entry.meta) {
          body.push(
            new Paragraph({
              tabStops: [{ type: TabStopType.RIGHT, position: contentWidth }],
              children: [
                new TextRun({ text: primaryLabel, bold: true, size: entrySz, font }),
                new Tab(),
                new TextRun({ text: entry.meta, size: contactSz, font, color: "000000" })
              ],
              spacing: { before: 95, after: 15 }
            })
          );
        } else if (primaryLabel) {
          body.push(
            new Paragraph({
              children: [new TextRun({ text: primaryLabel, bold: true, size: entrySz, font })],
              spacing: { before: 95, after: 15 }
            })
          );
        } else if (entry.meta) {
          body.push(
            new Paragraph({
              children: [new TextRun({ text: entry.meta, size: contactSz, font, color: "222222" })],
              spacing: { after: 20 }
            })
          );
        }

        if (entry.titleSecondary) {
          body.push(
            new Paragraph({
              children: [new TextRun({ text: entry.titleSecondary, italics: true, size: noteSz, font, color: "222222" })],
              spacing: { after: 25 }
            })
          );
        }
      } else {
        const titleRuns = entry.titlePrimary
          ? [
              new TextRun({ text: entry.titlePrimary, bold: true, size: entrySz, font }),
              ...(entry.titleSecondary
                ? [new TextRun({ text: ` | ${entry.titleSecondary}`, size: entrySz, font })]
                : [])
            ]
          : [new TextRun({ text: entry.title, bold: true, size: entrySz, font })];

        if (entry.title && entry.meta) {
          body.push(
            new Paragraph({
              tabStops: [{ type: TabStopType.RIGHT, position: contentWidth }],
              children: [
                ...titleRuns,
                new Tab(),
                new TextRun({ text: entry.meta, size: contactSz, font, color: "000000" })
              ],
              spacing: { before: isCompact ? 55 : 90, after: isCompact ? 15 : 25 }
            })
          );
        } else if (entry.title) {
          body.push(
            new Paragraph({
              children: titleRuns,
              spacing: { before: isCompact ? 55 : 90, after: isCompact ? 15 : 25 }
            })
          );
        } else if (entry.meta) {
          body.push(
            new Paragraph({
              children: [new TextRun({ text: entry.meta, size: contactSz, font, color: "222222" })],
              spacing: { after: isCompact ? 15 : 25 }
            })
          );
        }
      }

      const entryNotes = entry.notes?.length ? entry.notes : entry.note ? [entry.note] : [];
      entryNotes.forEach((noteLine) => {
        const colonIdx = noteLine.indexOf(":");
        if (colonIdx > 0 && colonIdx < 28) {
          const label = noteLine.slice(0, colonIdx);
          const rest = noteLine.slice(colonIdx + 1);
          body.push(
            new Paragraph({
              children: [
                new TextRun({ text: `${label}:`, bold: true, size: noteSz, font, color: "222222" }),
                new TextRun({ text: rest, size: noteSz, font, color: "222222" })
              ],
              spacing: { after: isCompact ? 15 : 20 }
            })
          );
        } else {
          body.push(
            new Paragraph({
              children: [new TextRun({ text: noteLine, size: noteSz, font, color: "222222" })],
              spacing: { after: isCompact ? 15 : 20 }
            })
          );
        }
      });

      entry.bullets.forEach((bullet) => {
        body.push(
          new Paragraph({
            children: [new TextRun({ text: bullet, size: bodySz, font })],
            bullet: { level: 0 },
            spacing: { after: isCompact ? 15 : 25 }
          })
        );
      });
    });
  });

  return new Document({
    creator: document.name || "Aris CV",
    title: document.name ? `CV ${document.name}` : "CV",
    description: "Curriculum Vitae",
    styles: {
      default: {
        document: { run: { font, size: bodySz, color: "000000" } },
        heading1: {
          run: {
            font,
            size: headingSz,
            bold: true,
            color: accentHex,
            allCaps: true,
            characterSpacing: 6
          },
          paragraph: { spacing: { before: isCompact ? 110 : 180, after: isCompact ? 30 : 45 } }
        }
      }
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: margin, right: margin, bottom: margin, left: margin }
          }
        },
        children: body
      }
    ]
  });
};

export const exportPdf = async (
  resume: ResumeProfile,
  lang: "id" | "en" = "id",
  options?: ExportFileOptions
) => {
  const { pdf } = await import("@react-pdf/renderer");
  const document = await buildPdfDocument(resume, lang, options);
  const blob = await pdf(document as Parameters<typeof pdf>[0]).toBlob();
  downloadBlob(blob, `${buildAtsFileName(resume, lang, options?.targetJobTitle)}.pdf`);
};

export const exportDocx = async (
  resume: ResumeProfile,
  lang: "id" | "en" = "id",
  options?: ExportFileOptions
) => {
  const { Packer } = await import("docx");
  const document = await buildDocxDocument(resume, lang, options);
  const blob = await Packer.toBlob(document);
  downloadBlob(blob, `${buildAtsFileName(resume, lang, options?.targetJobTitle)}.docx`);
};

export const exportTextFallback = (
  resume: ResumeProfile,
  lang: "id" | "en" = "id",
  options?: ExportFileOptions
) => {
  const blob = new Blob([buildPlainTextResume(resume, lang, options)], { type: "text/plain;charset=utf-8" });
  downloadBlob(blob, `${buildAtsFileName(resume, lang, options?.targetJobTitle)}.txt`);
};

export type ExportImageOptions = ExportFileOptions & {
  format?: "png" | "jpeg";
  scale?: number;
};

/**
 * Merender setiap halaman CV A4 menjadi berkas gambar PNG atau JPG beresolusi tinggi
 * langsung di browser agar mudah dikirim melalui chat maupun lampiran cepat.
 */
export const exportImage = async (
  resume: ResumeProfile,
  lang: "id" | "en" = "id",
  options?: ExportImageOptions
): Promise<{ pageCount: number; fileNames: string[] }> => {
  if (typeof window === "undefined") {
    throw new Error("Ekspor gambar hanya tersedia di browser.");
  }

  const format = options?.format === "jpeg" ? "jpeg" : "png";
  const ext = format === "jpeg" ? "jpg" : "png";
  const mimeType = format === "jpeg" ? "image/jpeg" : "image/png";
  const scale = options?.scale ?? 2.5;
  const baseName = buildAtsFileName(resume, lang, options?.targetJobTitle);

  const { pdf } = await import("@react-pdf/renderer");
  const documentNode = await buildPdfDocument(resume, lang, options);
  const pdfBlob = await pdf(documentNode as Parameters<typeof pdf>[0]).toBlob();
  const pdfBytes = new Uint8Array(await pdfBlob.arrayBuffer());

  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

  const loadingTask = pdfjs.getDocument({ data: pdfBytes });
  let pdfDoc: Awaited<typeof loadingTask.promise> | null = null;
  const fileNames: string[] = [];

  try {
    pdfDoc = await loadingTask.promise;
    const totalPages = pdfDoc.numPages;

    for (let pageNum = 1; pageNum <= totalPages; pageNum += 1) {
      const page = await pdfDoc.getPage(pageNum);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));

      const ctx = canvas.getContext("2d");
      if (!ctx) {
        throw new Error("Browser tidak mendukung rendering kanvas untuk ekspor gambar.");
      }
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({
        canvas,
        viewport,
        background: "#ffffff"
      }).promise;

      const imageBlob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (blob) => {
            if (blob) resolve(blob);
            else reject(new Error("Gagal mengonversi halaman CV menjadi gambar."));
          },
          mimeType,
          format === "jpeg" ? 0.94 : undefined
        );
      });

      const fileName = totalPages > 1 ? `${baseName}_Hal${pageNum}.${ext}` : `${baseName}.${ext}`;
      downloadBlob(imageBlob, fileName);
      fileNames.push(fileName);

      if (pageNum < totalPages) {
        await new Promise((r) => window.setTimeout(r, 250));
      }
    }

    return { pageCount: totalPages, fileNames };
  } finally {
    if (pdfDoc) {
      await pdfDoc.cleanup();
    }
    await loadingTask.destroy();
  }
};
