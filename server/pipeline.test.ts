import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { extractTextFromPdf, PdfExtractionError } from './services/pdfExtractor.js';
import { buildPassages, retrieveEvidenceForClaim } from './services/retriever.js';
import {
  enforceVerbatimEvidence,
  findVerbatimQuoteInPassage,
} from './services/geminiVerifier.js';
import type { RetrievedPassage } from '../shared/types.js';

function wrapText(text: string, maxChars = 78): string[] {
  const out: string[] = [];
  for (const rawLine of text.split('\n')) {
    if (rawLine.length <= maxChars) {
      out.push(rawLine);
      continue;
    }
    const words = rawLine.split(/\s+/);
    let current = '';
    for (const word of words) {
      if (current && current.length + 1 + word.length > maxChars) {
        out.push(current);
        current = word;
      } else {
        current = current ? `${current} ${word}` : word;
      }
    }
    if (current) out.push(current);
  }
  return out;
}

async function createMultiPagePdf(pageTexts: string[]): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);

  for (const text of pageTexts) {
    const page = pdfDoc.addPage([612, 792]);
    if (text.trim()) {
      const lines = wrapText(text);
      let y = 720;
      for (const line of lines) {
        page.drawText(line, { x: 50, y, size: 11, font });
        y -= 18;
      }
    }
  }

  const bytes = await pdfDoc.save();
  return Buffer.from(bytes);
}

describe('PDF Extraction with Page Preservation', () => {
  it('extracts text per page and preserves 1-indexed page numbers', async () => {
    const buffer = await createMultiPagePdf([
      'Acme Corp Annual Report 2025.\nTotal revenue reached $42.5 million in fiscal year 2025.',
      'Security Policy Overview.\nAll production API keys must be rotated every 90 days.',
      'Employee Benefits.\nFull-time employees receive 20 days of paid annual leave.',
    ]);

    const result = await extractTextFromPdf(buffer);

    expect(result.pageCount).toBe(3);
    expect(result.pagesWithText).toBe(3);
    expect(result.emptyPages).toEqual([]);
    expect(result.hasExtractableText).toBe(true);
    expect(result.warning).toBeNull();
    expect(result.pages[0].pageNumber).toBe(1);
    expect(result.pages[0].text).toContain('$42.5 million');
    expect(result.pages[1].pageNumber).toBe(2);
    expect(result.pages[1].text).toContain('rotated every 90 days');
    expect(result.pages[2].pageNumber).toBe(3);
    expect(result.pages[2].text).toContain('20 days of paid annual leave');
  });

  it('flags a warning when the uploaded PDF contains no extractable text', async () => {
    const emptyPdfBuffer = await createMultiPagePdf(['', '']);
    const result = await extractTextFromPdf(emptyPdfBuffer);

    expect(result.pageCount).toBe(2);
    expect(result.pagesWithText).toBe(0);
    expect(result.emptyPages).toEqual([1, 2]);
    expect(result.hasExtractableText).toBe(false);
    expect(result.warning).toMatch(/No extractable text/i);
  });

  it('flags a partial warning when some pages have no text', async () => {
    const mixedBuffer = await createMultiPagePdf([
      'Page one contains clear selectable text for verification.',
      '',
    ]);
    const result = await extractTextFromPdf(mixedBuffer);

    expect(result.hasExtractableText).toBe(true);
    expect(result.pagesWithText).toBe(1);
    expect(result.emptyPages).toEqual([2]);
    expect(result.warning).toMatch(/1 of 2 pages contained no extractable text/i);
  });

  it('rejects non-PDF binary content cleanly', async () => {
    const fakeBuffer = Buffer.from('Not a PDF file at all', 'utf8');
    await expect(extractTextFromPdf(fakeBuffer)).rejects.toBeInstanceOf(
      PdfExtractionError
    );
  });
});

describe('Keyword-Based Evidence Retriever', () => {
  it('retrieves matching passages with exact page numbers for supporting and conflicting claims', async () => {
    const buffer = await createMultiPagePdf([
      'Acme Corp Annual Report 2025.\nTotal revenue reached $42.5 million in fiscal year 2025, an increase of 14% over 2024.',
      'Security Policy Overview.\nAll production API keys must be rotated every 90 days and stored in a hardware vault.',
      'Employee Benefits.\nFull-time employees receive 20 days of paid annual leave plus 10 public holidays.',
    ]);

    const extracted = await extractTextFromPdf(buffer);
    const passages = buildPassages(extracted.pages);

    // Supporting claim -> should retrieve page 1
    const revenueHits = retrieveEvidenceForClaim(
      'Acme Corp total revenue reached $42.5 million in fiscal year 2025.',
      passages
    );
    expect(revenueHits.length).toBeGreaterThan(0);
    expect(revenueHits[0].pageNumber).toBe(1);
    expect(revenueHits[0].text).toContain('$42.5 million');

    // Conflicting claim (wrong number: 30 days vs 90 days) -> should still retrieve page 2!
    const conflictHits = retrieveEvidenceForClaim(
      'Production API keys must be rotated every 30 days.',
      passages
    );
    expect(conflictHits.length).toBeGreaterThan(0);
    expect(conflictHits[0].pageNumber).toBe(2);
    expect(conflictHits[0].text).toContain('rotated every 90 days');

    // Unrelated claim -> should return empty array
    const unrelatedHits = retrieveEvidenceForClaim(
      'The lunar rover launched from Cape Canaveral in November.',
      passages
    );
    expect(unrelatedHits).toEqual([]);
  });

  it('retrieves both primary rights clauses and cross-page restricting sub-clauses while deprioritizing TOC lines', async () => {
    const buffer = await createMultiPagePdf([
      'CONTENTS\n18. Abolition of titles ...... 1\n19. Protection of certain rights regarding freedom of speech, etc. ...... 2\n20. Protection in respect of conviction for offences ...... 4',
      '19. Protection of certain rights regarding freedom of speech, etc.—(1) All citizens shall have the right—\n(a) to freedom of speech and expression;\n(b) to assemble peaceably and without arms;\n(c) to form associations or unions.',
      '(2) Nothing in sub-clause (a) of clause (1) shall affect the operation of any existing law, or prevent the State from making any law, in so far as such law imposes reasonable restrictions on the exercise of the right conferred by the said sub-clause in the interests of the sovereignty and integrity of India, the security of the State, friendly relations with foreign States, public order, decency or morality.',
      '20. Protection in respect of conviction for offences.—(1) No person shall be convicted of any offence except for violation of a law in force at the time of the commission of the act.',
    ]);

    const extracted = await extractTextFromPdf(buffer);
    const passages = buildPassages(extracted.pages);

    const hits = retrieveEvidenceForClaim(
      'Article 19(1)(a) provides an absolute and unrestricted right to freedom of speech.',
      passages,
      { topK: 8 }
    );

    const pagesReturned = hits.map((h) => h.pageNumber);
    // Must retrieve BOTH page 2 (Article 19(1)(a)) AND page 3 (Article 19(2) restriction)
    expect(pagesReturned).toContain(2);
    expect(pagesReturned).toContain(3);
    // Top hit should be substantive page 2, not Table of Contents page 1
    expect(hits[0].pageNumber).toBe(2);
    // Page 3 passage should contain the reasonable restrictions clause
    const page3Hit = hits.find((h) => h.pageNumber === 3);
    expect(page3Hit?.text).toContain('reasonable restrictions');
  });

  it('retrieves separate exception/proviso clauses for general statutory or contract claims', async () => {
    const buffer = await createMultiPagePdf([
      'Section 14. Right to Full Refund.\n(1) Every customer shall be entitled to a full refund of the purchase price upon request.\n\n(2) Provided that nothing in clause (1) shall apply to custom-manufactured items or requests submitted after 30 days from delivery.',
      'Section 15. Shipping Timelines.\nStandard domestic orders are dispatched within 3 business days.',
    ]);

    const extracted = await extractTextFromPdf(buffer);
    const passages = buildPassages(extracted.pages);

    const hits = retrieveEvidenceForClaim(
      'Section 14 grants customers an unconditional right to a full refund without any exceptions.',
      passages,
      { topK: 8 }
    );

    expect(hits.some((h) => h.text.includes('full refund'))).toBe(true);
    expect(hits.some((h) => h.text.includes('Provided that nothing in clause (1)'))).toBe(true);
  });
});

describe('Verbatim Evidence Guardrail', () => {
  const samplePassages: RetrievedPassage[] = [
    {
      passageId: 'P2-1',
      pageNumber: 2,
      text: 'All production API keys must be rotated every 90 days and stored in a hardware vault.',
      score: 6.4,
      matchedKeywords: ['production', 'api', 'keys', 'rotated', 'days'],
    },
  ];

  it('finds exact verbatim quotes despite minor whitespace differences', () => {
    const quote = findVerbatimQuoteInPassage(
      samplePassages[0].text,
      'production API keys  must be rotated every 90 days'
    );
    expect(quote).toBe('production API keys must be rotated every 90 days');
  });

  it('derives page number strictly from retrieved passage for FOUND claims', () => {
    const verified = enforceVerbatimEvidence(
      'claim-1',
      'Production API keys must be rotated every 90 days.',
      {
        status: 'FOUND',
        passageId: 'P2-1',
        quote: 'All production API keys must be rotated every 90 days',
        reasoning: 'Page 2 explicitly states the 90-day rotation requirement.',
      },
      samplePassages
    );

    expect(verified.status).toBe('FOUND');
    expect(verified.pageNumber).toBe(2);
    expect(verified.quote).toBe('All production API keys must be rotated every 90 days');
  });

  it('downgrades FOUND to NOT_LOCATED if the model cites a non-existent passage ID and fabricated quote', () => {
    const verified = enforceVerbatimEvidence(
      'claim-2',
      'API keys expire after 7 days.',
      {
        status: 'FOUND',
        passageId: 'P99-9',
        quote: 'API keys expire every seven days.',
        reasoning: 'Invented reference.',
      },
      samplePassages
    );

    expect(verified.status).toBe('NOT_LOCATED');
    expect(verified.pageNumber).toBeNull();
    expect(verified.quote).toBeNull();
  });

  it('preserves CONFLICTING status with verbatim passage fallback if quote slightly paraphrased', () => {
    const verified = enforceVerbatimEvidence(
      'claim-3',
      'Production API keys must be rotated every 30 days.',
      {
        status: 'CONFLICTING',
        passageId: 'P2-1',
        quote: 'Production keys are rotated every 90 days instead.',
        reasoning: 'The document requires rotation every 90 days, contradicting 30 days.',
      },
      samplePassages
    );

    expect(verified.status).toBe('CONFLICTING');
    expect(verified.pageNumber).toBe(2);
    // Must fall back to exact verbatim text from the PDF, never the paraphrased quote
    expect(samplePassages[0].text).toContain(verified.quote ?? '');
  });
});

describe('Sample Demonstration Dataset (examples/)', () => {
  it('extracts all 4 pages cleanly and retrieves exact evidence pages for sample claims', async () => {
    const pdfPath = path.resolve(process.cwd(), 'examples/nexus-cloud-security-policy.pdf');
    expect(fs.existsSync(pdfPath)).toBe(true);

    const buffer = fs.readFileSync(pdfPath);
    const extracted = await extractTextFromPdf(buffer);

    expect(extracted.pageCount).toBe(4);
    expect(extracted.pagesWithText).toBe(4);
    expect(extracted.hasExtractableText).toBe(true);
    expect(extracted.warning).toBeNull();

    const passages = buildPassages(extracted.pages);

    // Claim 1 -> Page 1 (60 calendar days rotation)
    const c1 = retrieveEvidenceForClaim(
      'Production service API keys and database credentials must be rotated at least once every 60 calendar days.',
      passages
    );
    expect(c1[0].pageNumber).toBe(1);
    expect(c1[0].text).toContain('60 calendar days');

    // Claim 2 -> Page 3 (4 hours SOC reporting)
    const c2 = retrieveEvidenceForClaim(
      'Suspected data breaches or unauthorized production access must be reported to the Security Operations Center within 4 hours of discovery.',
      passages
    );
    expect(c2[0].pageNumber).toBe(3);
    expect(c2[0].text).toContain('4 hours of discovery');

    // Claim 3 -> Page 2 (Section 2.1(2) international remote work restriction)
    const c3 = retrieveEvidenceForClaim(
      'Section 2.1 gives employees an unrestricted right to work remotely from any country worldwide without prior approval or time limits.',
      passages
    );
    expect(c3.some((p) => p.pageNumber === 2 && p.text.includes('14 consecutive calendar days'))).toBe(true);

    // Claim 4 -> Page 3 (7 years audit log retention contradicting 90 days)
    const c4 = retrieveEvidenceForClaim(
      'Immutable production audit logs are deleted after 90 days and retained for less than one year.',
      passages
    );
    expect(c4[0].pageNumber).toBe(3);
    expect(c4[0].text).toContain('minimum period of 7 years');
  });
});
