import { PDFDocument } from "@cantoo/pdf-lib";

export interface PdfPageInfo {
  pageIndex: number;
  width: number;
  height: number;
}

export interface PdfTextSegment {
  id: string;
  pageIndex: number;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  lineHeight: number;
  minY: number;
  maxY: number;
}

export interface ExtractedPdfData {
  pages: PdfPageInfo[];
  segments: PdfTextSegment[];
}

export interface TranslatedSegment extends PdfTextSegment {
  translatedText: string;
}

interface RawTextItem {
  text: string;
  x: number;
  y: number;
  width: number;
  fontSize: number;
}

interface LineGroup {
  pageIndex: number;
  text: string;
  x: number;
  y: number;
  endX: number;
  fontSize: number;
}

let pdfjsPromise: Promise<typeof import("pdfjs-dist")> | null = null;

async function getPdfJs() {
  if (typeof window === "undefined") {
    throw new Error("PDF parsing is only supported in a browser environment.");
  }
  if (!pdfjsPromise) {
    pdfjsPromise = import("pdfjs-dist").then((pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = new URL(
        "pdfjs-dist/build/pdf.worker.min.mjs",
        import.meta.url
      ).toString();
      return pdfjs;
    });
  }
  return pdfjsPromise;
}

function normalizeExtractedText(input: string): string {
  return input
    .replace(/\uFB01/g, "fi")
    .replace(/\uFB02/g, "fl")
    .replace(/\u00A0/g, " ");
}

function groupItemsIntoLines(
  items: RawTextItem[],
  pageIndex: number
): LineGroup[] {
  if (items.length === 0) return [];

  const sorted = [...items].sort((a, b) => {
    const yTol = Math.max(3, Math.min(a.fontSize, b.fontSize) * 0.4);
    if (Math.abs(a.y - b.y) > yTol) {
      return b.y - a.y;
    }
    return a.x - b.x;
  });

  const lines: LineGroup[] = [];

  for (const item of sorted) {
    const lastLine = lines[lines.length - 1];
    const yTol = Math.max(3, item.fontSize * 0.45);

    if (lastLine && Math.abs(lastLine.y - item.y) <= yTol) {
      const gap = item.x - lastLine.endX;
      const needsSpace =
        gap > item.fontSize * 0.16 &&
        !lastLine.text.endsWith(" ") &&
        !item.text.startsWith(" ");

      lastLine.text = `${lastLine.text}${needsSpace ? " " : ""}${item.text}`;
      lastLine.endX = Math.max(lastLine.endX, item.x + item.width);
      lastLine.fontSize = (lastLine.fontSize + item.fontSize) / 2;
    } else {
      lines.push({
        pageIndex,
        text: item.text,
        x: item.x,
        y: item.y,
        endX: item.x + item.width,
        fontSize: item.fontSize,
      });
    }
  }

  return lines.map((line) => ({
    ...line,
    text: line.text.replace(/\s+/g, " ").trim(),
  })).filter((line) => line.text.length > 0);
}

function groupLinesIntoSegments(lines: LineGroup[]): PdfTextSegment[] {
  if (lines.length === 0) return [];

  const segments: PdfTextSegment[] = [];
  let current: PdfTextSegment | null = null;

  for (const line of lines) {
    const fontSize = Math.max(7, Math.min(line.fontSize, 36));
    const lineWidth = Math.max(12, line.endX - line.x);

    if (current) {
      const verticalGap = current.minY - line.y;
      const maxLineGap = current.fontSize * 1.75;
      const fontRatio = fontSize / current.fontSize;
      const leftShift = Math.abs(line.x - current.x);
      const isListMarker = /^([•\-*\u2022]|\d+[.)])\s/.test(line.text);

      const canMerge =
        verticalGap > 0 &&
        verticalGap <= maxLineGap &&
        fontRatio >= 0.85 &&
        fontRatio <= 1.15 &&
        leftShift <= Math.max(24, current.fontSize * 2) &&
        !isListMarker;

      if (canMerge) {
        const joiner = current.text.endsWith("-") ? "" : " ";
        current.text = `${current.text}${joiner}${line.text}`;
        current.width = Math.max(current.width, line.endX - current.x);
        current.minY = line.y;
        current.height = current.maxY - (line.y - fontSize * 0.25);
        current.lineHeight = Math.max(current.lineHeight, verticalGap);
        continue;
      }

      segments.push(current);
    }

    current = {
      id: `p${line.pageIndex}-${segments.length}`,
      pageIndex: line.pageIndex,
      text: line.text,
      x: line.x,
      y: line.y,
      width: lineWidth,
      height: fontSize * 1.25,
      fontSize,
      lineHeight: fontSize * 1.22,
      minY: line.y,
      maxY: line.y + fontSize,
    };
  }

  if (current) {
    segments.push(current);
  }

  return segments;
}

/**
 * Extracts page metadata and line/paragraph-grouped text segments with coordinates from a PDF.
 */
export async function extractPdfSegments(
  pdfBytes: ArrayBuffer
): Promise<ExtractedPdfData> {
  const pdfjs = await getPdfJs();
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(pdfBytes.slice(0)),
  });
  const pdf = await loadingTask.promise;

  const pages: PdfPageInfo[] = [];
  const allSegments: PdfTextSegment[] = [];

  try {
    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const viewport = page.getViewport({ scale: 1 });
      const [vx0, vy0] = viewport.viewBox;

      pages.push({
        pageIndex: pageNum - 1,
        width: viewport.width,
        height: viewport.height,
      });

      const textContent = await page.getTextContent();
      const rawItems: RawTextItem[] = [];

      for (const item of textContent.items) {
        if (!("str" in item) || typeof item.str !== "string") continue;
        const normalized = normalizeExtractedText(item.str);
        if (!normalized.trim()) continue;

        const fontSize =
          Math.hypot(item.transform[0], item.transform[1]) ||
          item.height ||
          12;
        const x = item.transform[4] - vx0;
        const y = item.transform[5] - vy0;
        const width = item.width > 0 ? item.width : normalized.length * fontSize * 0.5;

        rawItems.push({
          text: normalized,
          x,
          y,
          width,
          fontSize,
        });
      }

      const lines = groupItemsIntoLines(rawItems, pageNum - 1);
      const pageSegments = groupLinesIntoSegments(lines);
      allSegments.push(...pageSegments);
    }
  } finally {
    await loadingTask.destroy();
  }

  return { pages, segments: allSegments };
}

async function renderPageToPng(
  pdf: import("pdfjs-dist").PDFDocumentProxy,
  pageNumber: number,
  scale = 1.5
): Promise<Uint8Array | null> {
  const page = await pdf.getPage(pageNumber);
  const pageViewport = page.getViewport({ scale: 1 });
  const renderScale = Math.min(
    scale,
    4096 / pageViewport.width,
    4096 / pageViewport.height
  );
  const viewport = page.getViewport({ scale: renderScale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));

  const context = canvas.getContext("2d");
  if (!context) return null;

  await page.render({
    canvas,
    canvasContext: context,
    viewport,
  }).promise;

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((result) => resolve(result), "image/png")
  );
  if (!blob) return null;

  return new Uint8Array(await blob.arrayBuffer());
}

interface CanvasTextRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function getSegmentRect(
  segment: TranslatedSegment,
  page: PdfPageInfo,
  scale: number
): CanvasTextRect {
  const paddingX = 2;
  const paddingY = Math.max(2, segment.fontSize * 0.25);
  const left = Math.min(page.width, Math.max(0, segment.x - paddingX));
  const x = left * scale;
  const bottom = Math.max(0, segment.minY - paddingY);
  const width =
    Math.min(
      page.width - left,
      segment.width + paddingX * 2
    ) * scale;
  const height =
    Math.min(
      page.height - bottom,
      segment.maxY - segment.minY + paddingY * 2
    ) * scale;
  const y = (page.height - bottom) * scale - height;

  return { x, y, width, height };
}

function wrapCanvasText(
  context: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const lines: string[] = [];
  let line = "";

  for (const word of text.split(/\s+/).filter(Boolean)) {
    const candidate = line ? `${line} ${word}` : word;
    if (context.measureText(candidate).width <= maxWidth) {
      line = candidate;
      continue;
    }

    if (line) {
      lines.push(line);
      line = "";
    }

    for (const character of Array.from(word)) {
      if (line && context.measureText(line + character).width > maxWidth) {
        lines.push(line);
        line = "";
      }
      line += character;
    }
  }

  if (line) lines.push(line);
  return lines;
}

function drawTranslatedText(
  context: CanvasRenderingContext2D,
  segment: TranslatedSegment,
  page: PdfPageInfo,
  scale: number
) {
  const paddingX = 2;
  const paddingY = Math.max(2, segment.fontSize * 0.25);
  const rect = getSegmentRect(segment, page, scale);
  const canvasX = rect.x;
  const canvasY = rect.y;
  const canvasWidth = rect.width;
  const canvasHeight = rect.height;

  const text = normalizeExtractedText(segment.translatedText).trim();
  if (!text || canvasWidth <= 0 || canvasHeight <= 0) return;

  const inset = paddingX * scale;
  let fontSize = Math.max(6, Math.min(segment.fontSize * 0.92, 28));
  let lines: string[] = [];
  let lineHeight = 0;

  while (fontSize >= 6) {
    context.font = `${fontSize * scale}px Arial, sans-serif`;
    lines = wrapCanvasText(context, text, Math.max(1, canvasWidth - inset * 2));
    lineHeight = fontSize * scale * 1.15;
    if (lines.length * lineHeight <= canvasHeight - paddingY * scale) break;
    fontSize -= 0.5;
  }

  context.save();
  context.beginPath();
  context.rect(canvasX, canvasY, canvasWidth, canvasHeight);
  context.clip();
  context.font = `${Math.max(6, fontSize) * scale}px Arial, sans-serif`;
  context.fillStyle = "#171717";
  context.textBaseline = "top";

  const firstLineY = canvasY + paddingY * scale;
  for (const [index, line] of lines.entries()) {
    context.fillText(
      line,
      canvasX + inset,
      firstLineY + index * lineHeight,
      Math.max(1, canvasWidth - inset * 2)
    );
  }
  context.restore();
}

/**
 * Rebuilds a translated PDF with local page renders and browser-rendered text,
 * preserving Unicode scripts without sending the original PDF to a server.
 */
export async function rebuildTranslatedPdf(
  originalPdfBytes: ArrayBuffer,
  pages: PdfPageInfo[],
  translatedSegments: TranslatedSegment[]
): Promise<Blob> {
  const pdfDoc = await PDFDocument.create();

  const segmentsByPage = new Map<number, TranslatedSegment[]>();
  for (const segment of translatedSegments) {
    const existing = segmentsByPage.get(segment.pageIndex);
    if (existing) {
      existing.push(segment);
    } else {
      segmentsByPage.set(segment.pageIndex, [segment]);
    }
  }

  const pdfjs = await getPdfJs();
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(originalPdfBytes.slice(0)),
  });
  const sourcePdf = await loadingTask.promise;

  try {
    for (const pageInfo of pages) {
      const page = pdfDoc.addPage([pageInfo.width, pageInfo.height]);
      const background = await renderPageToPng(
        sourcePdf,
        pageInfo.pageIndex + 1
      );
      if (!background) {
        throw new Error(`Could not render PDF page ${pageInfo.pageIndex + 1}.`);
      }
      const backgroundImage = await pdfDoc.embedPng(background);
      page.drawImage(backgroundImage, {
        x: 0,
        y: 0,
        width: pageInfo.width,
        height: pageInfo.height,
      });

      const pageSegments = segmentsByPage.get(pageInfo.pageIndex) ?? [];
      if (pageSegments.length > 0) {
        const canvas = document.createElement("canvas");
        const scale = Math.min(
          2,
          4096 / pageInfo.width,
          4096 / pageInfo.height
        );
        canvas.width = Math.max(1, Math.ceil(pageInfo.width * scale));
        canvas.height = Math.max(1, Math.ceil(pageInfo.height * scale));

        const context = canvas.getContext("2d");
        if (!context) {
          throw new Error("Your browser could not create a PDF text canvas.");
        }

        context.fillStyle = "#fff";
        for (const segment of pageSegments) {
          const rect = getSegmentRect(segment, pageInfo, scale);
          context.fillRect(rect.x, rect.y, rect.width, rect.height);
        }

        for (const segment of pageSegments) {
          drawTranslatedText(context, segment, pageInfo, scale);
        }

        const overlayBlob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob((blob) => {
            if (blob) resolve(blob);
            else reject(new Error("Could not encode translated PDF text."));
          }, "image/png");
        });
        const overlayImage = await pdfDoc.embedPng(
          new Uint8Array(await overlayBlob.arrayBuffer())
        );
        page.drawImage(overlayImage, {
          x: 0,
          y: 0,
          width: pageInfo.width,
          height: pageInfo.height,
        });
      }
    }
  } finally {
    await loadingTask.destroy();
  }

  const savedBytes = await pdfDoc.save();
  return new Blob([new Uint8Array(savedBytes)], { type: "application/pdf" });
}
