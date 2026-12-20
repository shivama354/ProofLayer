import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { TextItem } from 'pdfjs-dist/types/src/display/api.js';
import type { ExtractedPage } from '../../shared/types.js';

export interface PdfExtractionResult {
  pageCount: number;
  pages: ExtractedPage[];
  pagesWithText: number;
  emptyPages: number[];
  wordCount: number;
  charCount: number;
  hasExtractableText: boolean;
  warning: string | null;
}

export class PdfExtractionError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'PdfExtractionError';
    this.statusCode = statusCode;
  }
}

function isTextItem(item: unknown): item is TextItem {
  return (
    typeof item === 'object' &&
    item !== null &&
    'str' in item &&
    typeof (item as TextItem).str === 'string'
  );
}

function normalizePageText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function reconstructPageText(items: unknown[]): string {
  const parts: string[] = [];
  let lastY: number | null = null;
  let lastHeight = 12;

  for (const rawItem of items) {
    if (!isTextItem(rawItem)) {
      continue;
    }

    const str = rawItem.str;
    const transform = Array.isArray(rawItem.transform) ? rawItem.transform : [];
    const currentY: number | null = typeof transform[5] === 'number' ? transform[5] : lastY;
    const itemHeight =
      typeof rawItem.height === 'number' && rawItem.height > 0
        ? rawItem.height
        : typeof transform[0] === 'number' && Math.abs(transform[0]) > 0
          ? Math.abs(transform[0])
          : lastHeight;

    if (lastY !== null && currentY !== null) {
      const yDelta = Math.abs(currentY - lastY);
      const lineRef = Math.max(lastHeight, itemHeight, 8);
      const prevPart = parts.length > 0 ? parts[parts.length - 1] : '';
      const prevEndedWithNewline = prevPart.endsWith('\n');

      if (yDelta > lineRef * 1.95) {
        parts.push(prevEndedWithNewline ? '\n' : '\n\n');
      } else if (yDelta > lineRef * 0.55) {
        if (!prevEndedWithNewline) {
          parts.push('\n');
        }
      } else if (
        parts.length > 0 &&
        str.length > 0 &&
        !/\s$/.test(prevPart) &&
        !/^\s/.test(str)
      ) {
        parts.push(' ');
      }
    }

    if (str.length > 0) {
      parts.push(str);
    }

    if (rawItem.hasEOL) {
      parts.push('\n');
    }

    if (currentY !== null) {
      lastY = currentY;
    }
    if (itemHeight > 0) {
      lastHeight = itemHeight;
    }
  }

  return normalizePageText(parts.join(''));
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export async function extractTextFromPdf(buffer: Buffer): Promise<PdfExtractionResult> {
  if (!buffer || buffer.length === 0) {
    throw new PdfExtractionError('The uploaded file is empty.');
  }

  // Validate PDF header signature (allow small leading whitespace/BOM if present)
  const headerProbe = buffer.subarray(0, 1024).toString('latin1');
  if (!headerProbe.includes('%PDF-')) {
    throw new PdfExtractionError(
      'The uploaded file does not appear to be a valid PDF document.'
    );
  }

  let pdfDocument: pdfjsLib.PDFDocumentProxy;
  try {
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(buffer),
      useSystemFonts: true,
      disableFontFace: true,
      verbosity: pdfjsLib.VerbosityLevel.ERRORS,
    });
    pdfDocument = await loadingTask.promise;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/password/i.test(message)) {
      throw new PdfExtractionError(
        'This PDF is password-protected and cannot be read. Please upload an unlocked PDF.'
      );
    }
    throw new PdfExtractionError(
      `Unable to parse PDF file. It may be corrupted or unsupported (${message}).`
    );
  }

  try {
    const pageCount = pdfDocument.numPages;
    const pages: ExtractedPage[] = [];
    const emptyPages: number[] = [];
    let totalWords = 0;
    let totalChars = 0;
    let readableAlnumChars = 0;

    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber++) {
      const page = await pdfDocument.getPage(pageNumber);
      const textContent = await page.getTextContent();
      const text = reconstructPageText(textContent.items);
      const charCount = text.length;
      const wordCount = countWords(text);
      const alnumOnPage = (text.match(/[a-zA-Z0-9]/g) ?? []).length;

      pages.push({
        pageNumber,
        text,
        charCount,
        wordCount,
      });

      if (alnumOnPage === 0) {
        emptyPages.push(pageNumber);
      }

      totalWords += wordCount;
      totalChars += charCount;
      readableAlnumChars += alnumOnPage;
    }

    const pagesWithText = pageCount - emptyPages.length;
    const hasExtractableText = readableAlnumChars >= 5 && totalWords > 0;

    let warning: string | null = null;
    if (!hasExtractableText) {
      warning =
        'No extractable text was detected in this PDF. It may be a scanned document, image-only PDF, or use non-standard font encoding. ProofLayer requires selectable text to answer questions and verify claims.';
    } else if (emptyPages.length > 0) {
      const listedPages =
        emptyPages.length <= 5
          ? ` (page${emptyPages.length > 1 ? 's' : ''} ${emptyPages.join(', ')})`
          : '';
      warning = `${emptyPages.length} of ${pageCount} pages contained no extractable text${listedPages}. Evidence verification will only search pages with extracted text.`;
    }

    return {
      pageCount,
      pages,
      pagesWithText,
      emptyPages,
      wordCount: totalWords,
      charCount: totalChars,
      hasExtractableText,
      warning,
    };
  } finally {
    await pdfDocument.destroy();
  }
}
