import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import type {
  ClaimVerificationResult,
  ExtractedPage,
  Passage,
  RetrievedPassage,
  VerificationStatus,
} from '../../shared/types.js';
import {
  retrieveEvidenceForClaim,
  scoreExceptionSignals,
  tokenize,
} from './retriever.js';

export interface VerifiableDocument {
  id: string;
  filename: string;
  pageCount: number;
  pages: ExtractedPage[];
  passages: Passage[];
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';
const MAX_DOCUMENT_CHARS_FOR_ANSWER = 450_000;
const VERIFICATION_CONCURRENCY = 4;

/**
 * Resolves and loads the server-side .env file from the project root
 * (works whether launched via `tsx server/index.ts` or `node dist-server/server/index.js`
 * and regardless of current working directory).
 */
export function loadServerEnv(): void {
  if (process.env.PROOFLAYER_DISABLE_ENV_FILE === '1') {
    return;
  }
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(__dirname, '../../.env'),
    path.resolve(__dirname, '../../../.env'),
  ];

  for (const envPath of candidates) {
    if (fs.existsSync(envPath)) {
      dotenv.config({ path: envPath, override: true });
      return;
    }
  }
}

export class GeminiServiceError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode = 500) {
    super(message);
    this.name = 'GeminiServiceError';
    this.statusCode = statusCode;
  }
}

export function getConfiguredModel(): string {
  const configured = process.env.GEMINI_MODEL?.trim();
  return configured || DEFAULT_GEMINI_MODEL;
}

export function isApiKeyConfigured(): boolean {
  let key = process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim();
  if (!key || key === 'your_gemini_api_key_here') {
    loadServerEnv();
    key = process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim();
  }
  return Boolean(key && key !== 'your_gemini_api_key_here');
}

function createGeminiClient(): GoogleGenAI {
  let apiKey = process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim();
  if (!apiKey || apiKey === 'your_gemini_api_key_here') {
    loadServerEnv();
    apiKey = process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim();
  }
  if (!apiKey || apiKey === 'your_gemini_api_key_here') {
    throw new GeminiServiceError(
      'GEMINI_API_KEY is not configured on the server. Add your Gemini API key to the .env file in the project root and restart the server.',
      503
    );
  }
  return new GoogleGenAI({ apiKey });
}

function mapGeminiError(error: unknown): GeminiServiceError {
  if (error instanceof GeminiServiceError) {
    return error;
  }

  const rawMessage = error instanceof Error ? error.message : String(error);
  const status =
    typeof error === 'object' && error !== null && 'status' in error
      ? Number((error as { status?: unknown }).status)
      : undefined;

  if (
    status === 401 ||
    status === 403 ||
    /api.?key|permission|unauthenticated|unauthorized/i.test(rawMessage)
  ) {
    return new GeminiServiceError(
      'Gemini API authentication failed. Please check that GEMINI_API_KEY on the server is valid and has API access enabled.',
      401
    );
  }

  if (status === 429 || /rate.?limit|quota|resource.?exhausted/i.test(rawMessage)) {
    return new GeminiServiceError(
      'Gemini API rate limit or quota was exceeded. Please wait a moment and try again.',
      429
    );
  }

  if (status === 400 || /invalid.?argument/i.test(rawMessage)) {
    return new GeminiServiceError(
      'The request could not be processed by Gemini. Try shortening your question or checking the configured model name.',
      400
    );
  }

  if (/fetch|network|enotfound|econnrefused|timeout|aborted/i.test(rawMessage)) {
    return new GeminiServiceError(
      'Could not reach the Gemini API service. Please check server network connectivity and try again.',
      502
    );
  }

  return new GeminiServiceError(
    'An unexpected error occurred while communicating with the Gemini API. Please try again.',
    502
  );
}

function extractInteractionText(interaction: {
  output_text?: string | null;
  steps?: Array<{
    type?: string;
    content?: Array<{ type?: string; text?: string }>;
  }>;
}): string | null {
  if (typeof interaction.output_text === 'string' && interaction.output_text.trim()) {
    return interaction.output_text.trim();
  }

  if (Array.isArray(interaction.steps)) {
    const textParts: string[] = [];
    for (const step of interaction.steps) {
      if (step?.type !== 'model_output' || !Array.isArray(step.content)) continue;
      for (const item of step.content) {
        if (item?.type === 'text' && typeof item.text === 'string' && item.text.trim()) {
          textParts.push(item.text);
        }
      }
    }
    const joined = textParts.join('').trim();
    if (joined) {
      return joined;
    }
  }

  return null;
}

function parseJsonOutput<T>(rawText: string | null | undefined, contextLabel: string): T {
  if (!rawText || !rawText.trim()) {
    throw new GeminiServiceError(
      `Gemini returned an empty response during ${contextLabel}. Please try again.`,
      502
    );
  }

  let cleaned = rawText.trim();
  const fenceMatch = cleaned.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  }

  try {
    return JSON.parse(cleaned) as T;
  } catch {
    throw new GeminiServiceError(
      `Gemini returned malformed structured output during ${contextLabel}. Please try again.`,
      502
    );
  }
}

function formatDocumentPagesForPrompt(
  doc: VerifiableDocument,
  question: string
): string {
  const totalDocChars = doc.pages.reduce((sum, p) => sum + p.text.length, 0);

  // If the entire PDF fits comfortably in prompt budget, pass all pages in order
  if (totalDocChars <= MAX_DOCUMENT_CHARS_FOR_ANSWER) {
    return doc.pages
      .filter((p) => p.text.trim().length > 0)
      .map((p) => `--- PAGE ${p.pageNumber} ---\n${p.text}`)
      .join('\n\n');
  }

  // For very large PDFs (e.g., 400+ page statutes/constitutions), select relevant pages
  // plus their immediate neighbouring pages so provisions and exceptions are never truncated.
  const hits = retrieveEvidenceForClaim(question, doc.passages, { topK: 18 });
  const selectedPageNumbers = new Set<number>();

  for (const hit of hits) {
    for (let delta = -1; delta <= 2; delta++) {
      const candidatePage = hit.pageNumber + delta;
      if (candidatePage >= 1 && candidatePage <= doc.pageCount) {
        selectedPageNumbers.add(candidatePage);
      }
    }
  }

  const orderedPages =
    selectedPageNumbers.size > 0
      ? doc.pages.filter((p) => selectedPageNumbers.has(p.pageNumber) && p.text.trim())
      : doc.pages.filter((p) => p.text.trim());

  const sections: string[] = [];
  let totalChars = 0;

  for (const page of orderedPages) {
    const block = `--- PAGE ${page.pageNumber} ---\n${page.text}`;
    if (totalChars + block.length > MAX_DOCUMENT_CHARS_FOR_ANSWER) {
      const remaining = MAX_DOCUMENT_CHARS_FOR_ANSWER - totalChars;
      if (remaining > 500) {
        sections.push(block.slice(0, remaining) + '\n[Document excerpt truncated due to length limit]');
      }
      break;
    }
    sections.push(block);
    totalChars += block.length;
  }

  return sections.join('\n\n');
}

export async function generateGroundedAnswer(
  doc: VerifiableDocument,
  question: string,
  customPromptGuidance?: string | null
): Promise<string> {
  const client = createGeminiClient();
  const model = getConfiguredModel();
  const documentContext = formatDocumentPagesForPrompt(doc, question);

  const inputBlocks = [
    `DOCUMENT FILENAME: ${doc.filename}`,
    '',
    'DOCUMENT TEXT (organized by PDF page):',
    documentContext,
    '',
  ];

  if (customPromptGuidance && customPromptGuidance.trim() && customPromptGuidance.trim() !== question.trim()) {
    inputBlocks.push(`ADDITIONAL ANALYSIS INSTRUCTIONS (from user prompt):\n${customPromptGuidance.trim()}`, '');
  }

  inputBlocks.push(`USER QUESTION: ${question.trim()}`);

  try {
    let lastError: unknown = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const interaction = await client.interactions.create({
          model,
          store: false,
          system_instruction: [
            'You are ProofLayer, a strict document-grounded question answering assistant.',
            'Answer the user question using ONLY facts explicitly present in the uploaded PDF document text provided below.',
            'Rules:',
            '1. Never use external knowledge, assumptions, or unstated facts.',
            '2. Keep the answer concise, clear, and factual.',
            '3. Preserve exact numbers, dates, percentages, names, exceptions, and qualifiers from the document.',
            '4. If the document does not contain enough information to answer part or all of the question, state that clearly without guessing.',
            '5. Do not invent page numbers or citations.',
          ].join('\n'),
          input: inputBlocks.join('\n'),
          generation_config: {
            thinking_level: 'low',
          },
        });

        const answerText = extractInteractionText(interaction);
        if (!answerText) {
          console.error('[ProofLayer] Empty grounded answer interaction:', {
            attempt: attempt + 1,
            status: interaction.status,
            usage: interaction.usage,
          });
          throw new GeminiServiceError(
            'Gemini did not return an answer for this question. Please try again.',
            502
          );
        }
        return answerText;
      } catch (innerError) {
        const mapped = mapGeminiError(innerError);
        lastError = mapped;
        if (attempt === 0 && mapped.statusCode === 502) {
          await new Promise((r) => setTimeout(r, 600));
          continue;
        }
        throw mapped;
      }
    }
    throw lastError;
  } catch (error) {
    throw mapGeminiError(error);
  }
}

export async function extractFactualClaims(
  answer: string,
  question: string | null
): Promise<string[]> {
  const client = createGeminiClient();
  const model = getConfiguredModel();

  try {
    let parsed: { claims?: unknown } = {};
    let lastError: unknown = null;

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const interaction = await client.interactions.create({
          model,
          store: false,
          system_instruction: [
            'You are an atomic factual claim extractor for an evidence verification system.',
            'Extract individual, self-contained factual claims to be verified independently against the source PDF.',
            'Rules:',
            '1. CLOSED YES/NO QUESTION PROPOSITION: If ORIGINAL QUESTION is a closed yes/no factual question testing a specific proposition (e.g., "Does X give an absolute right without restrictions?", "Is X exempt from Y?", "Can X be terminated without notice?"), extract that exact affirmative proposition as a declarative factual claim FIRST, preserving all qualifiers (e.g. "absolute", "without restrictions", "unconditional", numbers, dates, clause references). Do NOT also emit a duplicate simple negation of that same proposition from the answer.',
            '2. ANSWER CLAIMS: Extract distinct, self-contained atomic factual claims from TEXT TO DECOMPOSE INTO CLAIMS. Split compound sentences when they assert distinct facts.',
            '3. Resolve pronouns (e.g., "it", "they", "this right", "this policy") so every claim is understandable on its own.',
            '4. Preserve exact figures, dates, entities, percentages, scope qualifiers, conditions, exceptions, and provision numbers. NEVER split a qualifying condition or proviso (e.g. "in so far as...", "provided that...", "subject to...", "unless...") away from the rule it qualifies.',
            '5. Do NOT extract meta-statements that merely say the document lacks information (e.g., "The document does not mention X").',
            '6. Do NOT invent claims unrelated to the question or text.',
            '7. Return at most 15 distinct factual claims. If there are no verifiable factual claims, return an empty array.',
          ].join('\n'),
          input: [
            question ? `ORIGINAL QUESTION: ${question.trim()}\n` : '',
            'TEXT TO DECOMPOSE INTO CLAIMS:',
            answer.trim(),
          ].join('\n'),
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                claims: {
                  type: 'array',
                  description: 'List of atomic, self-contained factual claims extracted from the text.',
                  items: { type: 'string' },
                },
              },
              required: ['claims'],
            },
          },
          generation_config: {
            thinking_level: 'low',
          },
        });

        parsed = parseJsonOutput<{ claims?: unknown }>(
          extractInteractionText(interaction),
          'claim extraction'
        );
        lastError = null;
        break;
      } catch (innerError) {
        const mapped = mapGeminiError(innerError);
        lastError = mapped;
        if (attempt === 0 && mapped.statusCode === 502) {
          await new Promise((r) => setTimeout(r, 600));
          continue;
        }
        throw mapped;
      }
    }

    if (lastError) {
      throw lastError;
    }

    if (!Array.isArray(parsed.claims)) {
      return [];
    }

    const seen = new Set<string>();
    const claims: string[] = [];
    for (const item of parsed.claims) {
      if (typeof item !== 'string') continue;
      const trimmed = item.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      claims.push(trimmed);
      if (claims.length >= 15) break;
    }

    return claims;
  } catch (error) {
    throw mapGeminiError(error);
  }
}

export interface RawClaimVerification {
  status: VerificationStatus;
  passageId: string;
  quote: string;
  reasoning: string;
}

function normalizeForMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Locates an exact verbatim substring inside `passageText` that corresponds to `candidateQuote`.
 * Returns null if `candidateQuote` cannot be found verbatim (ignoring whitespace/smart-quote differences).
 */
export function findVerbatimQuoteInPassage(
  passageText: string,
  candidateQuote: string
): string | null {
  const cleanedQuote = candidateQuote
    .trim()
    .replace(/^["'“‘]+|["'”’]+$/g, '')
    .trim();

  if (cleanedQuote.length < 8) {
    return null;
  }

  // Fast exact match
  const exactIdx = passageText.indexOf(cleanedQuote);
  if (exactIdx !== -1) {
    return passageText.slice(exactIdx, exactIdx + cleanedQuote.length);
  }

  // Whitespace- and quote-normalized search mapping back to original indices
  const normChars: string[] = [];
  const origIndices: number[] = [];
  let prevWasSpace = false;

  for (let i = 0; i < passageText.length; i++) {
    const ch = passageText[i];
    if (/\s/.test(ch)) {
      if (!prevWasSpace && normChars.length > 0) {
        normChars.push(' ');
        origIndices.push(i);
        prevWasSpace = true;
      }
    } else {
      prevWasSpace = false;
      let mapped = ch.toLowerCase();
      if (mapped === '“' || mapped === '”') mapped = '"';
      else if (mapped === '‘' || mapped === '’') mapped = "'";
      else if (mapped === '–' || mapped === '—') mapped = '-';
      normChars.push(mapped);
      origIndices.push(i);
    }
  }

  const normalizedPassage = normChars.join('').trimEnd();
  const normalizedNeedle = normalizeForMatch(cleanedQuote);
  const matchIdx = normalizedPassage.indexOf(normalizedNeedle);

  if (matchIdx === -1) {
    return null;
  }

  const startOrig = origIndices[matchIdx];
  const endNormIdx = Math.min(matchIdx + normalizedNeedle.length - 1, origIndices.length - 1);
  const endOrig = origIndices[endNormIdx] + 1;

  return passageText.slice(startOrig, endOrig).trim();
}

function selectBestVerbatimFallback(
  passageText: string,
  claim: string,
  status: VerificationStatus = 'FOUND'
): string {
  // If passage is already compact, return the entire verbatim passage
  if (passageText.length <= 360) {
    return passageText;
  }

  const claimStems = new Set(tokenize(claim).map((t) => t.stem));
  const sentences = passageText
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sentences.length <= 2) {
    return passageText;
  }

  let bestIdx = 0;
  let bestScore = -1;

  for (let i = 0; i < sentences.length; i++) {
    const stems = tokenize(sentences[i]).map((t) => t.stem);
    const overlap = stems.filter((s) => claimStems.has(s)).length;
    const exceptionWeight =
      status === 'CONFLICTING' ? scoreExceptionSignals(sentences[i]) * 1.5 : 0;
    const score = overlap + exceptionWeight;
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  // Return the best sentence as a verbatim substring of passageText
  const chosen = sentences[bestIdx];
  const idx = passageText.indexOf(chosen);
  if (idx === -1) {
    return passageText;
  }
  return passageText.slice(idx, idx + chosen.length);
}

/**
 * Deterministic anti-hallucination guardrail:
 * - Page numbers are ALWAYS derived from verified retrieved PDF passages.
 * - Quotes are ALWAYS verified verbatim substrings of the retrieved PDF passage.
 * - Claims marked FOUND or CONFLICTING without a verifiable retrieved passage
 *   are safely downgraded to NOT_LOCATED.
 */
export function enforceVerbatimEvidence(
  claimId: string,
  claim: string,
  raw: RawClaimVerification,
  retrievedPassages: RetrievedPassage[]
): ClaimVerificationResult {
  const validStatuses: VerificationStatus[] = ['FOUND', 'CONFLICTING', 'NOT_LOCATED'];
  const normalizedStatus = String(raw.status ?? '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_') as VerificationStatus;

  const status: VerificationStatus = validStatuses.includes(normalizedStatus)
    ? normalizedStatus
    : 'NOT_LOCATED';

  const passageById = new Map(retrievedPassages.map((p) => [p.passageId, p]));
  let matchedPassage = raw.passageId ? passageById.get(raw.passageId.trim()) : undefined;

  // If passageId wasn't matched directly, see if the quote exists verbatim in any retrieved passage
  let verifiedQuote: string | null = null;
  if (matchedPassage && raw.quote) {
    verifiedQuote = findVerbatimQuoteInPassage(matchedPassage.text, raw.quote);
  }

  if (!matchedPassage && raw.quote) {
    for (const candidate of retrievedPassages) {
      const found = findVerbatimQuoteInPassage(candidate.text, raw.quote);
      if (found) {
        matchedPassage = candidate;
        verifiedQuote = found;
        break;
      }
    }
  }

  const cleanReasoning =
    typeof raw.reasoning === 'string' && raw.reasoning.trim()
      ? raw.reasoning.trim()
      : 'No reasoning was provided for this verification result.';

  if (status === 'FOUND' || status === 'CONFLICTING') {
    if (!matchedPassage) {
      return {
        id: claimId,
        claim,
        status: 'NOT_LOCATED',
        quote: null,
        pageNumber: null,
        reasoning:
          'No verifiable passage from the retrieved PDF evidence could be linked to substantiate or contradict this claim.',
        retrievedPassages,
      };
    }

    const finalQuote =
      verifiedQuote ?? selectBestVerbatimFallback(matchedPassage.text, claim, status);

    return {
      id: claimId,
      claim,
      status,
      quote: finalQuote,
      pageNumber: matchedPassage.pageNumber,
      reasoning: cleanReasoning,
      retrievedPassages,
    };
  }

  // NOT_LOCATED: never fabricate a quote or page number.
  // Only include an excerpt if a real retrieved passage matched verbatim.
  if (matchedPassage && verifiedQuote) {
    return {
      id: claimId,
      claim,
      status: 'NOT_LOCATED',
      quote: verifiedQuote,
      pageNumber: matchedPassage.pageNumber,
      reasoning: cleanReasoning,
      retrievedPassages,
    };
  }

  return {
    id: claimId,
    claim,
    status: 'NOT_LOCATED',
    quote: null,
    pageNumber: null,
    reasoning: cleanReasoning,
    retrievedPassages,
  };
}

async function verifySingleClaim(
  claimId: string,
  claim: string,
  retrievedPassages: RetrievedPassage[]
): Promise<ClaimVerificationResult> {
  if (retrievedPassages.length === 0) {
    return {
      id: claimId,
      claim,
      status: 'NOT_LOCATED',
      quote: null,
      pageNumber: null,
      reasoning:
        'No passages in the uploaded PDF matched the key terms of this claim.',
      retrievedPassages: [],
    };
  }

  const client = createGeminiClient();
  const model = getConfiguredModel();

  const formattedPassages = retrievedPassages
    .map((p) => {
      const sourceLabel =
        p.retrievalSource === 'exception'
          ? 'Exception / Limitation Context'
          : p.retrievalSource === 'neighbor'
            ? 'Neighbouring Clause Context'
            : 'Primary Match';
      return `[Passage ${p.passageId} | Page ${p.pageNumber} | ${sourceLabel}]\n${p.text}`;
    })
    .join('\n\n');

  try {
    let lastError: unknown = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const interaction = await client.interactions.create({
          model,
          store: false,
          system_instruction: [
            'You are a strict evidence verification engine for ProofLayer.',
            'Evaluate whether the COMPLETE CLAIM is supported by, contradicted by, or not located in the RETRIEVED PDF PASSAGES.',
            'CRITICAL GROUNDING RULE: Base your judgement EXCLUSIVELY on the text inside RETRIEVED PDF PASSAGES. Never use outside, pre-trained, or general world knowledge—even if a claim is true in general, if the retrieved passages do not substantiate it, return NOT_LOCATED.',
            '',
            'Mandatory multi-passage evaluation process:',
            '1. Read ALL retrieved passages together before classifying. Do NOT stop at the first passage that mentions the same topic or provision.',
            '2. Legal, regulatory, and policy documents frequently grant a rule or right in one clause and qualify, restrict, or carve out exceptions to it in neighbouring clauses, sub-clauses, provisos, or separate limitation sections (e.g., "reasonable restrictions", "Provided that...", "Subject to...", "Nothing in sub-clause...", "Notwithstanding...", "Except as..."). Always compare the COMPLETE claim against BOTH the primary provision AND all related clauses, exceptions, and limitations.',
            '',
            'Classification rules (follow rigorously):',
            '- FOUND: Retrieved passages directly and unambiguously support EVERY factual element and qualifier of the claim, AND no retrieved passage introduces a contradiction, restriction, or exception that invalidates the claim as stated. NEVER classify a claim as FOUND merely because one passage discusses the same topic or supports only part of the claim.',
            '- CONFLICTING: One or more retrieved passages directly contradict the claim or contradict a material qualifier/scope of the claim — including when a claim asserts an absolute, unrestricted, unlimited, unconditional, universal, or exception-free rule/right while another passage establishes restrictions, limitations, conditions, provisos, or exceptions on that rule/right. Distinguish contradiction from missing evidence.',
            '- NOT_LOCATED: The retrieved passages do not contain sufficient evidence to verify OR contradict the claim (information is absent, unmentioned, or only tangentially related). NEVER classify missing or unmentioned evidence as CONFLICTING.',
            '',
            'Output rules:',
            '- passageId: Exact Passage ID (e.g. "P12-2") of the deciding passage. For CONFLICTING, you MUST select the passage containing the actual contradicting provision, restriction, or exception (not just a general grant passage). Return "" if NOT_LOCATED and no passage is relevant.',
            '- quote: An EXACT, character-for-character verbatim substring copied from that chosen passage (no ellipses, no paraphrasing). Return "" if NOT_LOCATED with no relevant passage.',
            '- reasoning: 1 to 3 clear, objective sentences explaining the decision. For CONFLICTING claims involving a grant plus a restriction/exception, clearly note both the primary provision and the contradicting limitation/exception.',
          ].join('\n'),
          input: [
            `COMPLETE CLAIM TO VERIFY:\n${claim}`,
            '',
            'RETRIEVED PDF PASSAGES (inspect all passages before deciding):',
            formattedPassages,
          ].join('\n'),
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                status: {
                  type: 'string',
                  enum: ['FOUND', 'CONFLICTING', 'NOT_LOCATED'],
                },
                passageId: {
                  type: 'string',
                  description: 'Exact passage ID from the retrieved passages, or empty string if none.',
                },
                quote: {
                  type: 'string',
                  description: 'Exact verbatim substring copied from the chosen passage, or empty string if none.',
                },
                reasoning: {
                  type: 'string',
                  description: 'Clear 1-3 sentence explanation for the classification.',
                },
              },
              required: ['status', 'passageId', 'quote', 'reasoning'],
            },
          },
          generation_config: {
            thinking_level: 'medium',
          },
        });

        const rawText = extractInteractionText(interaction);
        if (!rawText) {
          console.error('[ProofLayer] Empty claim verification interaction:', {
            claimId,
            attempt: attempt + 1,
            status: interaction.status,
            usage: interaction.usage,
          });
        }

        const parsed = parseJsonOutput<RawClaimVerification>(
          rawText,
          'claim verification'
        );

        return enforceVerbatimEvidence(claimId, claim, parsed, retrievedPassages);
      } catch (innerError) {
        const mapped = mapGeminiError(innerError);
        lastError = mapped;
        // Retry once on transient 502 network/empty/malformed output, not on auth/quota errors
        if (attempt === 0 && mapped.statusCode === 502) {
          await new Promise((r) => setTimeout(r, 600));
          continue;
        }
        throw mapped;
      }
    }

    throw lastError;
  } catch (error) {
    throw mapGeminiError(error);
  }
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function runWorker(): Promise<void> {
    while (nextIndex < items.length) {
      const current = nextIndex++;
      results[current] = await worker(items[current], current);
    }
  }

  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    () => runWorker()
  );
  await Promise.all(workers);
  return results;
}

export async function verifyClaimsAgainstDocument(
  doc: VerifiableDocument,
  claims: string[]
): Promise<ClaimVerificationResult[]> {
  if (claims.length === 0) {
    return [];
  }

  return mapWithConcurrency(claims, VERIFICATION_CONCURRENCY, async (claim, idx) => {
    const retrievedPassages = retrieveEvidenceForClaim(claim, doc.passages, {
      topK: 8,
    });
    return verifySingleClaim(`claim-${idx + 1}`, claim, retrievedPassages);
  });
}
