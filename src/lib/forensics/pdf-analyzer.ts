import { PDFDocument } from "pdf-lib";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import { ValidationError } from "@/lib/errors";
import { MAX_OFFER_PDF_PAGES } from "@/lib/forensics/validation";
import type { ForensicSignal, PdfForensicReport } from "@/types/offer";

const DESIGN_EDITORS = [
  "canva",
  "photoshop",
  "illustrator",
  "figma",
  "gimp",
  "ilovepdf",
  "smallpdf",
  "sejda",
  "pdfescape",
  "foxit phantompdf",
];

interface PositionedTextRun {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontName: string;
  fontFamily: string;
}

export interface PdfAnalysisOutput {
  forensicReport: PdfForensicReport;
  extractedText: string;
}

function createSignal(
  code: ForensicSignal["code"],
  severity: ForensicSignal["severity"],
  explanation: string,
): ForensicSignal {
  return {
    code,
    severity,
    explanation,
    isConclusiveProof: false,
  };
}

function scanRawStructure(bytes: Buffer): {
  eofMarkers: number;
  prevMarkers: number;
  hasDigitalSignature: boolean;
  hasActiveContent: boolean;
} {
  const text = bytes.toString("latin1");
  const eofMatches = text.match(/%%EOF/g);
  const prevMatches = text.match(/\/Prev\s+\d+/g);
  const hasDigitalSignature = /\/Type\s*\/Sig\b/.test(text) || /\/ByteRange\s*\[/.test(text);
  const hasActiveContent =
    /\/JavaScript\b/.test(text) || /\/JS\b/.test(text) || /\/Launch\b/.test(text);

  return {
    eofMarkers: eofMatches ? eofMatches.length : 0,
    prevMarkers: prevMatches ? prevMatches.length : 0,
    hasDigitalSignature,
    hasActiveContent,
  };
}

function analyzePageTextLayout(runs: readonly PositionedTextRun[]): {
  mixedFontLines: number;
  fontSizeAnomalies: number;
  baselineMisalignments: number;
} {
  // Group positioned text runs into visual horizontal rows within 3.2pt tolerance
  const lines: PositionedTextRun[][] = [];
  const sorted = [...runs].sort((a, b) => b.y - a.y || a.x - b.x);

  for (const run of sorted) {
    if (!run.text.trim()) {
      continue;
    }
    const existingLine = lines.find((line) => {
      const anchor = line[0];
      return anchor ? Math.abs(anchor.y - run.y) <= 3.2 : false;
    });
    if (existingLine) {
      existingLine.push(run);
    } else {
      lines.push([run]);
    }
  }

  let mixedFontLines = 0;
  let fontSizeAnomalies = 0;
  let baselineMisalignments = 0;

  for (const line of lines) {
    if (line.length < 2) {
      continue;
    }
    const lineText = line.map((r) => r.text).join(" ");
    const hasNumbers = /\d/.test(lineText);
    if (!hasNumbers) {
      continue;
    }

    const families = new Set(line.map((r) => r.fontFamily || r.fontName));
    if (families.size >= 2) {
      mixedFontLines += 1;
    }

    const sizes = line.map((r) => r.height).filter((h) => h > 0);
    if (sizes.length >= 2) {
      const minSize = Math.min(...sizes);
      const maxSize = Math.max(...sizes);
      if (maxSize - minSize >= 1.8) {
        fontSizeAnomalies += 1;
      }
    }

    const ys = line.map((r) => r.y);
    const ySpread = Math.max(...ys) - Math.min(...ys);
    if (ySpread >= 0.9 && ySpread <= 3.2) {
      baselineMisalignments += 1;
    }
  }

  return { mixedFontLines, fontSizeAnomalies, baselineMisalignments };
}

function countNearWhiteRectangles(
  fnArray: readonly number[],
  argsArray: readonly unknown[],
): number {
  const { OPS } = pdfjsLib;
  let isNearWhiteFill = false;
  let pendingRect = false;
  let whiteoutCount = 0;

  for (let i = 0; i < fnArray.length; i += 1) {
    const fn = fnArray[i];
    const args = argsArray[i];

    if (fn === OPS.setFillRGBColor && Array.isArray(args) && args.length >= 1) {
      const [r, g, b] = args as unknown[];
      if (typeof r === "string") {
        const hex = r.toLowerCase();
        isNearWhiteFill = hex === "#ffffff" || hex === "#fefefe" || hex === "#fdfdfd";
      } else if (typeof r === "number" && typeof g === "number" && typeof b === "number") {
        const scale = r > 1 || g > 1 || b > 1 ? 255 : 1;
        isNearWhiteFill = r / scale >= 0.95 && g / scale >= 0.95 && b / scale >= 0.95;
      }
    } else if (fn === OPS.setFillGray && Array.isArray(args) && typeof args[0] === "number") {
      isNearWhiteFill = args[0] >= 0.95;
    } else if (fn === OPS.rectangle && Array.isArray(args) && args.length >= 4) {
      const width = Math.abs(Number(args[2] ?? 0));
      const height = Math.abs(Number(args[3] ?? 0));
      pendingRect = width >= 15 && width <= 450 && height >= 8 && height <= 80;
    } else if (
      (fn === OPS.fill || fn === OPS.eoFill || fn === OPS.fillStroke) &&
      pendingRect &&
      isNearWhiteFill
    ) {
      whiteoutCount += 1;
      pendingRect = false;
    } else if (fn === OPS.constructPath && Array.isArray(args) && isNearWhiteFill) {
      const drawOp = args[0];
      const minMax = args[2] as ArrayLike<number> | undefined;
      const isFilledOp =
        drawOp === OPS.fill ||
        drawOp === OPS.eoFill ||
        drawOp === OPS.fillStroke ||
        drawOp === OPS.eoFillStroke;
      if (isFilledOp && minMax && typeof minMax[2] === "number" && typeof minMax[3] === "number") {
        const width = Math.abs(Number(minMax[2]) - Number(minMax[0] ?? 0));
        const height = Math.abs(Number(minMax[3]) - Number(minMax[1] ?? 0));
        if (width >= 15 && width <= 450 && height >= 8 && height <= 80) {
          whiteoutCount += 1;
        }
      }
    }
  }

  return whiteoutCount;
}

export async function analyzePdfForensics(bytes: Buffer): Promise<PdfAnalysisOutput> {
  let pdfDoc: PDFDocument;
  try {
    // Passing base64 string avoids cross-realm Uint8Array instanceof failures inside jsdom/VM sandboxes.
    pdfDoc = await PDFDocument.load(bytes.toString("base64"), { ignoreEncryption: false });
  } catch {
    throw new ValidationError("PDF document is corrupted, encrypted, or cannot be parsed.");
  }

  const pageCount = pdfDoc.getPageCount();
  if (pageCount <= 0) {
    throw new ValidationError("PDF document contains zero pages.");
  }
  if (pageCount > MAX_OFFER_PDF_PAGES) {
    throw new ValidationError(`PDF exceeds maximum allowed length (${MAX_OFFER_PDF_PAGES} pages).`);
  }

  const creator = pdfDoc.getCreator() ?? null;
  const producer = pdfDoc.getProducer() ?? null;
  const creationDate = pdfDoc.getCreationDate()?.toISOString() ?? null;
  const modDate = pdfDoc.getModificationDate()?.toISOString() ?? null;

  const rawStruct = scanRawStructure(bytes);
  const signals: ForensicSignal[] = [];

  const combinedToolInfo = `${creator ?? ""} ${producer ?? ""}`.toLowerCase();
  if (DESIGN_EDITORS.some((tool) => combinedToolInfo.includes(tool))) {
    signals.push(
      createSignal(
        "METADATA_DESIGN_TOOL",
        "LOW",
        `PDF Creator/Producer metadata mentions an interactive design/PDF editor (${creator ?? producer}). Metadata alone is not proof of tampering.`,
      ),
    );
  }

  if (creationDate && modDate) {
    const diffMs = new Date(modDate).getTime() - new Date(creationDate).getTime();
    if (diffMs > 5 * 60 * 1000) {
      signals.push(
        createSignal(
          "METADATA_MODIFIED_AFTER_CREATE",
          "INFO",
          "PDF modification timestamp occurs more than 5 minutes after initial creation timestamp.",
        ),
      );
    }
  }

  if ((rawStruct.eofMarkers > 1 || rawStruct.prevMarkers > 0) && !rawStruct.hasDigitalSignature) {
    signals.push(
      createSignal(
        "INCREMENTAL_UPDATES_DETECTED",
        "MEDIUM",
        `Detected ${rawStruct.eofMarkers} %%EOF markers without an accompanying cryptographic digital signature.`,
      ),
    );
  }

  if (rawStruct.hasActiveContent) {
    signals.push(
      createSignal(
        "ACTIVE_CONTENT_DETECTED",
        "HIGH",
        "PDF contains active script or launch action markers (/JavaScript or /Launch).",
      ),
    );
  }

  const loadingTask = pdfjsLib.getDocument({
    data: Uint8Array.from(bytes),
    verbosity: 0,
    useSystemFonts: true,
    useWorkerFetch: false,
  });

  const parsedPdf = await loadingTask.promise;
  const textChunks: string[] = [];
  const distinctFonts = new Set<string>();
  let totalChars = 0;
  let totalImages = 0;
  let totalMixedFontLines = 0;
  let totalFontSizeAnomalies = 0;
  let totalBaselineMisalignments = 0;
  let totalWhiteouts = 0;

  try {
    for (let pageNum = 1; pageNum <= parsedPdf.numPages; pageNum += 1) {
      const page = await parsedPdf.getPage(pageNum);
      const textContent = await page.getTextContent();
      const operatorList = await page.getOperatorList();

      const pageRuns: PositionedTextRun[] = [];
      for (const item of textContent.items) {
        if (!("str" in item)) {
          continue;
        }
        const trimmed = item.str;
        totalChars += trimmed.replace(/\s+/g, "").length;
        if (trimmed) {
          textChunks.push(trimmed);
        }
        const style = textContent.styles[item.fontName];
        const fontFamily = style?.fontFamily ?? item.fontName;
        distinctFonts.add(fontFamily);

        pageRuns.push({
          text: trimmed,
          x: Number(item.transform[4] ?? 0),
          y: Number(item.transform[5] ?? 0),
          width: item.width,
          height: item.height || Math.abs(Number(item.transform[3] ?? 0)),
          fontName: item.fontName,
          fontFamily,
        });
      }

      const layout = analyzePageTextLayout(pageRuns);
      totalMixedFontLines += layout.mixedFontLines;
      totalFontSizeAnomalies += layout.fontSizeAnomalies;
      totalBaselineMisalignments += layout.baselineMisalignments;

      for (const op of operatorList.fnArray) {
        if (
          op === pdfjsLib.OPS.paintImageXObject ||
          op === pdfjsLib.OPS.paintInlineImageXObject ||
          op === pdfjsLib.OPS.paintImageMaskXObject
        ) {
          totalImages += 1;
        }
      }

      totalWhiteouts += countNearWhiteRectangles(operatorList.fnArray, operatorList.argsArray);
    }
  } finally {
    await loadingTask.destroy();
  }

  if (totalMixedFontLines > 0) {
    signals.push(
      createSignal(
        "MIXED_FONT_FAMILIES",
        "MEDIUM",
        `Detected ${totalMixedFontLines} numeric line(s) mixing distinct font families on the same baseline.`,
      ),
    );
  }

  if (totalFontSizeAnomalies > 0) {
    signals.push(
      createSignal(
        "FONT_SIZE_ANOMALY",
        "MEDIUM",
        `Detected ${totalFontSizeAnomalies} numeric line(s) with sudden font-size jumps (>= 1.8pt).`,
      ),
    );
  }

  if (totalBaselineMisalignments > 0) {
    signals.push(
      createSignal(
        "BASELINE_MISALIGNMENT",
        "MEDIUM",
        `Detected ${totalBaselineMisalignments} numeric line(s) with baseline vertical offsets.`,
      ),
    );
  }

  if (totalWhiteouts > 0 && totalChars > 0) {
    signals.push(
      createSignal(
        "OVERLAY_WHITEOUT_SUSPECT",
        "HIGH",
        `Detected ${totalWhiteouts} near-white filled rectangle(s) consistent with overlay/whiteout masking regions.`,
      ),
    );
  }

  const isImageOnly = totalChars < 40 && (totalImages > 0 || pageCount > 0);
  if (isImageOnly) {
    signals.push(
      createSignal(
        "RASTERIZED_IMAGE_ONLY_PDF",
        "LOW",
        "Document contains minimal or zero selectable text and appears flattened/rasterized; OCR fallback required.",
      ),
    );
  }

  return {
    forensicReport: {
      pageCount,
      metadata: {
        creator,
        producer,
        creationDate,
        modDate,
      },
      eofMarkers: rawStruct.eofMarkers,
      prevMarkers: rawStruct.prevMarkers,
      hasDigitalSignature: rawStruct.hasDigitalSignature,
      distinctFonts: [...distinctFonts],
      extractedCharCount: totalChars,
      imageObjectCount: totalImages,
      isImageOnly,
      signals,
    },
    extractedText: textChunks.join(" "),
  };
}
