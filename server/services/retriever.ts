import type { ExtractedPage, Passage, RetrievedPassage } from '../../shared/types.js';

const STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'been', 'being', 'by', 'can',
  'could', 'did', 'do', 'does', 'for', 'from', 'had', 'has', 'have', 'he',
  'her', 'here', 'hers', 'him', 'his', 'how', 'i', 'if', 'in', 'into', 'is',
  'it', 'its', 'may', 'might', 'more', 'most', 'must', 'no', 'not', 'of',
  'on', 'or', 'our', 'out', 'shall', 'she', 'should', 'so', 'some', 'such',
  'than', 'that', 'the', 'their', 'them', 'then', 'there', 'these', 'they',
  'this', 'those', 'to', 'too', 'under', 'up', 'us', 'very', 'was', 'we',
  'were', 'what', 'when', 'where', 'which', 'who', 'whom', 'why', 'will',
  'with', 'would', 'you', 'your',
  // Common meta-words in AI answers that add noise to document retrieval
  'according', 'document', 'report', 'paper', 'text', 'file', 'pdf', 'states',
  'stated', 'mentions', 'mentioned', 'indicates', 'indicated', 'notes', 'noted',
  'says', 'said', 'explains', 'explained', 'describes', 'described', 'claim',
  'based', 'provided', 'uploaded', 'information', 'also', 'however', 'therefore',
  'give', 'gives', 'provide', 'provides', 'any',
]);

const EXCEPTION_PHRASES: RegExp[] = [
  /\breasonable restrictions?\b/i,
  /\bimpos(?:e|es|ing|ed)\s+(?:reasonable\s+)?restrictions?\b/i,
  /\bprovided\s+that\b/i,
  /\bsubject\s+to\b/i,
  /\bnothing\s+in\s+(?:this|clause|sub-?clause|article|section)/i,
  /\bnotwithstanding\s+anything\b/i,
  /\bexcept\s+(?:as|where|when|for|in)\b/i,
  /\bsave\s+as\b/i,
  /\bshall\s+not\s+(?:affect|prevent|apply|be\s+deemed)\b/i,
  /\bprevent\s+the\s+state\s+from\b/i,
  /\bwithout\s+prejudice\b/i,
  /\bunless\s+otherwise\b/i,
  /\bdoes\s+not\s+apply\b/i,
  /\bnot\s+absolute\b/i,
  /\blimited\s+to\b/i,
  /\bin\s+so\s+far\s+as\b/i,
  /\bin\s+the\s+interests?\s+of\b/i,
  /\bsub-?clause\s*\([a-z0-9]+\)/i,
  /\bclause\s*\([0-9a-z]+\)/i,
];

const EXCEPTION_KEYWORDS = new Set([
  'restrict', 'restriction', 'restrictions', 'restricted',
  'limit', 'limitation', 'limitations', 'limited',
  'except', 'exception', 'exceptions', 'exempt', 'exemption', 'exemptions',
  'proviso', 'unless', 'notwithstanding', 'prohibit', 'prohibited', 'prohibition',
  'condition', 'conditions', 'conditional', 'qualify', 'qualified', 'qualification',
  'derogation', 'override', 'contrary', 'forbid', 'forbidden', 'bar', 'barred',
  'exclude', 'excluded', 'exclusion', 'exclusions', 'curtail', 'curtailed',
]);

const ABSOLUTIST_PATTERNS: RegExp[] = [
  /\babsolute\b/i,
  /\bunrestricted\b/i,
  /\bunlimited\b/i,
  /\bunconditional(?:ly)?\b/i,
  /\bwithout\s+(?:any\s+)?(?:restriction|restrictions|limit|limits|limitation|limitations|exception|exceptions|qualification|condition)\b/i,
  /\bno\s+(?:restriction|restrictions|limit|limits|limitation|limitations|exception|exceptions)\b/i,
  /\bunder\s+all\s+circumstances\b/i,
  /\bin\s+all\s+cases\b/i,
  /\balways\b/i,
  /\bnever\b/i,
  /\bexclusively\b/i,
  /\bsolely\b/i,
  /\bcannot\s+be\s+(?:restricted|limited|curtailed|suspended)\b/i,
  /\bimmune\s+from\b/i,
  /\bexempt\s+from\b/i,
];

interface TokenInfo {
  raw: string;
  normalized: string;
  stem: string;
  isNumeric: boolean;
}

export interface ClaimReference {
  kind: string; // e.g., 'article', 'section', 'clause', 'rule', 'regulation', 'paragraph'
  number: string; // e.g., '19', '21a'
  subclauses: string[]; // e.g., ['1', 'a']
}

function stemWord(word: string): string {
  if (word.length <= 3 || /\d/.test(word)) {
    return word;
  }
  if (word.endsWith('ies') && word.length > 4) {
    return `${word.slice(0, -3)}y`;
  }
  if (word.endsWith('ing') && word.length > 5) {
    return word.slice(0, -3);
  }
  if (word.endsWith('ed') && word.length > 4) {
    return word.slice(0, -2);
  }
  if (word.endsWith('es') && word.length > 4 && /(s|x|z|ch|sh)es$/.test(word)) {
    return word.slice(0, -2);
  }
  if (word.endsWith('s') && !word.endsWith('ss') && word.length > 3) {
    return word.slice(0, -1);
  }
  if (word.endsWith('ly') && word.length > 5) {
    return word.slice(0, -2);
  }
  return word;
}

export function tokenize(text: string): TokenInfo[] {
  // Match words, numbers, percentages, currencies, alphanumeric provision IDs like 21A
  const matches = text.match(/[$€£¥]?\d+(?:[.,]\d+)*%?(?:[a-zA-Z]{1,2}\b)?|[a-zA-Z][a-zA-Z0-9'-]*/g);
  if (!matches) return [];

  const tokens: TokenInfo[] = [];
  for (const raw of matches) {
    const cleaned = raw
      .toLowerCase()
      .replace(/^['-]+|['-]+$/g, '');

    if (!cleaned) continue;

    const isNumeric = /\d/.test(cleaned);
    if (!isNumeric && (cleaned.length < 2 || STOPWORDS.has(cleaned))) {
      continue;
    }

    const normalized = isNumeric ? cleaned.replace(/,/g, '') : cleaned;
    const stem = isNumeric ? normalized : stemWord(normalized);

    tokens.push({
      raw,
      normalized,
      stem,
      isNumeric,
    });
  }

  return tokens;
}

/**
 * Extracts general hierarchical legal/policy citations from any text,
 * such as "Article 19(1)(a)", "Section 42(3)", "Clause 8.2(b)", "Rule 12".
 */
export function extractClaimReferences(text: string): ClaimReference[] {
  const refs: ClaimReference[] = [];
  const seen = new Set<string>();

  const regex =
    /\b(article|art\.?|section|sec\.?|clause|rule|regulation|paragraph|para\.?)\s+(\d+[A-Za-z]?)((?:\s*\([0-9a-zA-Z]+\)|\.\d+)*)/gi;

  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    let kind = match[1].toLowerCase().replace(/\.$/, '');
    if (kind === 'art') kind = 'article';
    else if (kind === 'sec') kind = 'section';
    else if (kind === 'para') kind = 'paragraph';

    const number = match[2].toLowerCase();
    const tail = match[3] ?? '';
    const subclauses: string[] = [];

    const subRegex = /\(([0-9a-zA-Z]+)\)|\.(\d+)/g;
    let subMatch: RegExpExecArray | null;
    while ((subMatch = subRegex.exec(tail)) !== null) {
      const sub = (subMatch[1] ?? subMatch[2] ?? '').toLowerCase();
      if (sub) subclauses.push(sub);
    }

    const key = `${kind}:${number}:${subclauses.join('.')}`;
    if (!seen.has(key)) {
      seen.add(key);
      refs.push({ kind, number, subclauses });
    }
  }

  return refs;
}

/**
 * Detects whether a passage is likely a Table of Contents / Index listing
 * (e.g. dotted leaders "19. Protection of certain rights ..... 12").
 */
export function isTableOfContentsPassage(text: string): boolean {
  if (/\.{4,}/.test(text)) {
    return true;
  }
  if (/\b(?:table of contents|contents|arrangement of (?:articles|sections))\b/i.test(text)) {
    return true;
  }
  // Multiple short numbered heading lines ending with standalone page numbers
  const tocLineHits = text.match(/(?:^|\s)\d+[A-Z]?\.\s+[A-Z][^\n.]{4,70}\s+\d{1,4}(?=\s|$)/g);
  return Boolean(tocLineHits && tocLineHits.length >= 3);
}

/**
 * Detects a leading top-level legal/document section identifier in a substantive passage
 * (e.g. "Article 19.", "Section 12.", "19. Protection of certain rights...").
 */
function detectSectionHeadingRef(text: string): string | null {
  if (isTableOfContentsPassage(text)) {
    return null;
  }

  const trimmed = text.trim();

  // Explicit named heading near start: "Article 19", "Section 14A", "Clause 5"
  const namedMatch = trimmed.match(
    /^(?:\[?\s*)?(article|section|clause|rule|regulation|paragraph)\s+(\d+[A-Za-z]?)\b/i
  );
  if (namedMatch) {
    return `${namedMatch[1].toLowerCase()}:${namedMatch[2].toLowerCase()}`;
  }

  // Bare numbered statutory/constitutional article heading: "19. Protection of certain rights..."
  // or "21A. Right to education.—..."
  const bareNumbered = trimmed.match(
    /^(?:\[?\s*)?(\d{1,3}[A-Z]?)\.\s+[A-Z][a-zA-Z,\s-]{3,80}(?:[.—–:-]|\(\d+\))/
  );
  if (bareNumbered) {
    return `num:${bareNumbered[1].toLowerCase()}`;
  }

  return null;
}

/**
 * Scores how strongly a passage contains general exception, limitation,
 * restriction, proviso, or cross-clause qualification language.
 */
export function scoreExceptionSignals(text: string): number {
  let score = 0;

  for (const pattern of EXCEPTION_PHRASES) {
    if (pattern.test(text)) {
      score += 1.4;
    }
  }

  const tokens = tokenize(text);
  const seenKeywords = new Set<string>();
  for (const t of tokens) {
    if (
      (EXCEPTION_KEYWORDS.has(t.normalized) || EXCEPTION_KEYWORDS.has(t.stem)) &&
      !seenKeywords.has(t.stem)
    ) {
      seenKeywords.add(t.stem);
      score += 0.65;
    }
  }

  // Clause/proviso numbering like "(2) Nothing in..." or "(3) Provided that..."
  if (/(?:^|\s)\([2-9]\)\s+(?:nothing|provided|subject|notwithstanding|except|no|the\s+state)/i.test(text)) {
    score += 1.6;
  }

  return score;
}

export function hasAbsolutistOrScopeLanguage(claim: string): boolean {
  return ABSOLUTIST_PATTERNS.some((pattern) => pattern.test(claim));
}

function passageMatchesClaimReference(passage: Passage, ref: ClaimReference): number {
  let bonus = 0;

  // Check active section heading context (includes sibling clauses like (2), (3) under "19. ...")
  if (
    passage.sectionRef === `${ref.kind}:${ref.number}` ||
    passage.sectionRef === `num:${ref.number}`
  ) {
    bonus += 4.2;
  }

  // Direct mention of "Article 19" / "Section 42" in passage text
  const explicitRefRegex = new RegExp(
    `\\b(?:${ref.kind}|${ref.kind.slice(0, 3)}\\.?)\\s+${ref.number}\\b`,
    'i'
  );
  if (explicitRefRegex.test(passage.text)) {
    bonus += 3.0;
  }

  // Bare statutory heading inside passage text: "19. Protection..." or "19.—(1)"
  const bareHeadingRegex = new RegExp(
    `(?:^|\\s)${ref.number}\\.\\s*(?:[A-Z]|—|\\(1\\))`
  );
  if (bareHeadingRegex.test(passage.text)) {
    bonus += 3.5;
  }

  // Sub-clause or decimal subsection match boost (e.g. "(1)", "(a)", ".1", or "sub-clause (a)")
  for (const sub of ref.subclauses) {
    const subRegex = new RegExp(
      `\\(${sub}\\)|\\.${sub}\\b|sub-?clause\\s*\\(${sub}\\)|clause\\s*\\(${sub}\\)`,
      'i'
    );
    if (subRegex.test(passage.text)) {
      bonus += 1.1;
    }
  }

  return bonus;
}

function splitParagraphIntoSentences(paragraph: string): string[] {
  const sentences: string[] = [];
  const abbreviations = /(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|Inc|Ltd|Corp|Co|vs|etc|Fig|Eq|No|Vol|pp|p|St|U\.S|U\.K|e\.g|i\.e|Art|Sec|Cl)$/i;

  let start = 0;
  for (let i = 0; i < paragraph.length; i++) {
    const ch = paragraph[i];
    if (ch !== '.' && ch !== '!' && ch !== '?') {
      continue;
    }

    const next = paragraph[i + 1];
    if (ch === '.' && i > 0 && /\d/.test(paragraph[i - 1]) && next && /\d/.test(next)) {
      continue;
    }

    if (next && !/\s/.test(next)) {
      continue;
    }

    if (ch === '.') {
      const beforeDot = paragraph.slice(start, i).trim();
      const lastWord = beforeDot.split(/\s+/).pop() ?? '';
      if (abbreviations.test(lastWord)) {
        continue;
      }
    }

    const sentence = paragraph.slice(start, i + 1).trim();
    if (sentence) {
      sentences.push(sentence);
    }
    start = i + 1;
  }

  const tail = paragraph.slice(start).trim();
  if (tail) {
    sentences.push(tail);
  }

  return sentences.length > 0 ? sentences : [paragraph.trim()];
}

/**
 * Splits extracted PDF pages into verbatim, overlapping passages while preserving
 * exact 1-indexed PDF page numbers, sequential document ordering, and active section context.
 */
export function buildPassages(pages: ExtractedPage[]): Passage[] {
  const passages: Passage[] = [];
  const TARGET_CHARS = 520;
  const MAX_CHARS = 880;
  let activeSectionRef: string | null = null;

  for (const page of pages) {
    if (!page.text.trim()) {
      continue;
    }

    const paragraphs = page.text
      .split(/\n{2,}/)
      .map((p) => p.replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim())
      .filter(Boolean);

    const units: string[] = [];
    for (const para of paragraphs) {
      if (para.length <= MAX_CHARS) {
        units.push(para);
      } else {
        units.push(...splitParagraphIntoSentences(para));
      }
    }

    let indexOnPage = 0;
    let cursor = 0;

    while (cursor < units.length) {
      const windowUnits: string[] = [];
      let length = 0;
      let nextCursor = cursor;

      while (nextCursor < units.length) {
        const candidate = units[nextCursor];
        const addedLen = windowUnits.length === 0 ? candidate.length : candidate.length + 1;

        // Avoid merging a new top-level section heading into the tail of a prior section's passage
        if (windowUnits.length > 0 && detectSectionHeadingRef(candidate) !== null) {
          break;
        }

        if (windowUnits.length > 0 && length + addedLen > MAX_CHARS) {
          break;
        }

        windowUnits.push(candidate);
        length += addedLen;
        nextCursor++;

        if (length >= TARGET_CHARS) {
          break;
        }
      }

      const passageText = windowUnits.join(' ').trim();
      if (passageText) {
        const detectedHeading = detectSectionHeadingRef(passageText);
        if (detectedHeading) {
          activeSectionRef = detectedHeading;
        }

        indexOnPage++;
        passages.push({
          id: `P${page.pageNumber}-${indexOnPage}`,
          pageNumber: page.pageNumber,
          text: passageText,
          indexOnPage,
          globalIndex: passages.length,
          sectionRef: isTableOfContentsPassage(passageText) ? null : activeSectionRef,
        });
      }

      if (nextCursor >= units.length) {
        break;
      }

      cursor = windowUnits.length > 1 ? nextCursor - 1 : nextCursor;
    }
  }

  return passages;
}

export interface RetrievalOptions {
  topK?: number;
  minScore?: number;
}

/**
 * Multi-stage deterministic evidence retriever:
 * 1. Primary BM25 + structural provision matching (penalizing TOC/index entries).
 * 2. Cross-page sequential & same-section neighbour expansion to pull in sibling clauses,
 *    provisos, exceptions, and restrictions attached to the matched provision.
 * 3. Contradiction/exception pass for absolutist or scoped claims to locate limiting
 *    provisions anywhere in the document.
 */
export function retrieveEvidenceForClaim(
  claim: string,
  passages: Passage[],
  options: RetrievalOptions = {}
): RetrievedPassage[] {
  const topK = options.topK ?? 8;
  const minScore = options.minScore ?? 0.35;

  if (passages.length === 0) {
    return [];
  }

  const claimTokens = tokenize(claim);
  if (claimTokens.length === 0) {
    return [];
  }

  const claimRefs = extractClaimReferences(claim);
  const isAbsolutistClaim = hasAbsolutistOrScopeLanguage(claim);

  // Deduplicate query terms while tracking their importance
  const queryTerms = new Map<string, { display: string; isNumeric: boolean; weight: number }>();
  for (const token of claimTokens) {
    const existing = queryTerms.get(token.stem);
    if (!existing) {
      queryTerms.set(token.stem, {
        display: token.normalized,
        isNumeric: token.isNumeric,
        weight: token.isNumeric ? 1.8 : 1.0,
      });
    }
  }

  // Build claim bigrams for phrase proximity boost
  const claimBigrams = new Set<string>();
  for (let i = 0; i < claimTokens.length - 1; i++) {
    claimBigrams.add(`${claimTokens[i].stem} ${claimTokens[i + 1].stem}`);
  }

  // Tokenize passages and compute document frequency & average length
  const tokenizedPassages = passages.map((passage) => {
    const tokens = tokenize(passage.text);
    const tf = new Map<string, number>();
    const bigrams = new Set<string>();

    for (let i = 0; i < tokens.length; i++) {
      const stem = tokens[i].stem;
      tf.set(stem, (tf.get(stem) ?? 0) + 1);
      if (i < tokens.length - 1) {
        bigrams.add(`${stem} ${tokens[i + 1].stem}`);
      }
    }

    return {
      passage,
      length: tokens.length,
      tf,
      bigrams,
      isToc: isTableOfContentsPassage(passage.text),
      exceptionScore: scoreExceptionSignals(passage.text),
    };
  });

  const N = tokenizedPassages.length;
  const avgLength =
    tokenizedPassages.reduce((sum, p) => sum + p.length, 0) / Math.max(N, 1);

  const df = new Map<string, number>();
  for (const stem of queryTerms.keys()) {
    let count = 0;
    for (const p of tokenizedPassages) {
      if (p.tf.has(stem)) count++;
    }
    df.set(stem, count);
  }

  const k1 = 1.5;
  const b = 0.75;

  // --- Stage 1: Primary BM25 + Structural Reference Scoring ---
  const primaryCandidates: Array<RetrievedPassage & { globalIndex: number; sectionRef: string | null }> = [];

  for (const item of tokenizedPassages) {
    if (item.length === 0) continue;

    let bm25Score = 0;
    const matchedKeywords: string[] = [];
    let matchedNonNumeric = 0;

    for (const [stem, meta] of queryTerms.entries()) {
      const freq = item.tf.get(stem) ?? 0;
      if (freq === 0) continue;

      const docFreq = df.get(stem) ?? 0;
      const idf = Math.log((N - docFreq + 0.5) / (docFreq + 0.5) + 1) + 0.5;
      const numerator = freq * (k1 + 1);
      const denominator = freq + k1 * (1 - b + b * (item.length / Math.max(avgLength, 1)));

      bm25Score += idf * (numerator / denominator) * meta.weight;
      matchedKeywords.push(meta.display);
      if (!meta.isNumeric) {
        matchedNonNumeric++;
      }
    }

    let refBonus = 0;
    for (const ref of claimRefs) {
      refBonus += passageMatchesClaimReference(item.passage, ref);
    }

    if (matchedKeywords.length === 0 && refBonus === 0) {
      continue;
    }

    let bigramMatches = 0;
    for (const bg of claimBigrams) {
      if (item.bigrams.has(bg)) {
        bigramMatches++;
      }
    }

    const coverageRatio = matchedKeywords.length / queryTerms.size;
    let totalScore =
      bm25Score +
      bigramMatches * 1.15 +
      coverageRatio * 1.5 +
      refBonus +
      (matchedNonNumeric > 0 ? 0.1 : 0);

    // Penalize Table of Contents / index lines so actual provisions rank first
    if (item.isToc) {
      totalScore *= 0.15;
    }

    if (totalScore >= minScore) {
      primaryCandidates.push({
        passageId: item.passage.id,
        pageNumber: item.passage.pageNumber,
        text: item.passage.text,
        score: Number(totalScore.toFixed(3)),
        matchedKeywords,
        retrievalSource: 'keyword',
        globalIndex: item.passage.globalIndex,
        sectionRef: item.passage.sectionRef ?? null,
      });
    }
  }

  if (primaryCandidates.length === 0) {
    return [];
  }

  primaryCandidates.sort((a, b) => b.score - a.score || a.pageNumber - b.pageNumber);

  // Pick top primary anchor passages
  const anchorBudget = Math.min(Math.max(Math.ceil(topK / 2), 3), primaryCandidates.length);
  const anchors = primaryCandidates.slice(0, anchorBudget);
  const selectedById = new Map<string, RetrievedPassage>();

  for (const anchor of anchors) {
    selectedById.set(anchor.passageId, {
      passageId: anchor.passageId,
      pageNumber: anchor.pageNumber,
      text: anchor.text,
      score: anchor.score,
      matchedKeywords: anchor.matchedKeywords,
      retrievalSource: 'keyword',
    });
  }

  // --- Stage 2: Cross-Page Sequential & Same-Section Neighbour Expansion ---
  // Captures sibling clauses, provisos, exceptions, and restrictions (e.g. clause (2) after clause (1))
  // even when those clauses don't repeat the primary clause's keywords.
  const neighborPool = new Map<string, RetrievedPassage>();

  const topAnchorsForExpansion = anchors.slice(0, 3);
  for (let anchorRank = 0; anchorRank < topAnchorsForExpansion.length; anchorRank++) {
    const anchor = topAnchorsForExpansion[anchorRank];
    const rankDecay = anchorRank === 0 ? 1.0 : anchorRank === 1 ? 0.75 : 0.55;

    const startIdx = Math.max(0, anchor.globalIndex - 1);
    const endIdx = Math.min(tokenizedPassages.length - 1, anchor.globalIndex + 6);

    for (let idx = startIdx; idx <= endIdx; idx++) {
      if (idx === anchor.globalIndex) continue;

      const candidate = tokenizedPassages[idx];
      if (candidate.isToc || selectedById.has(candidate.passage.id)) continue;

      const distance = Math.abs(idx - anchor.globalIndex);
      const isFollowing = idx > anchor.globalIndex;
      const sameSection =
        Boolean(anchor.sectionRef) &&
        candidate.passage.sectionRef === anchor.sectionRef;

      // Only expand far forward (+3..+6) if still in the same section or strongly flagged as an exception
      if (distance > 2 && !sameSection && candidate.exceptionScore < 1.3) {
        continue;
      }

      let refSubclauseBonus = 0;
      for (const ref of claimRefs) {
        for (const sub of ref.subclauses) {
          const crossRefRegex = new RegExp(
            `(?:sub-?clause|clause)\\s*\\(${sub}\\)|\\(${sub}\\)`,
            'i'
          );
          if (crossRefRegex.test(candidate.passage.text)) {
            refSubclauseBonus += 1.8;
          }
        }
      }

      const proximityScore = (isFollowing ? 1.4 : 0.7) / distance;
      const sameSectionBonus = sameSection ? 2.4 : 0;
      const exceptionBonus =
        candidate.exceptionScore * (isAbsolutistClaim ? 1.5 : 1.1);

      const neighborScore =
        (proximityScore + sameSectionBonus + exceptionBonus + refSubclauseBonus) *
        rankDecay;

      if (neighborScore < 0.85) continue;

      const matchedTags: string[] = [];
      if (sameSection) matchedTags.push('same-section clause');
      if (candidate.exceptionScore >= 1.3) matchedTags.push('exception/restriction');
      if (refSubclauseBonus > 0) matchedTags.push('cross-reference');
      if (matchedTags.length === 0) matchedTags.push('adjacent context');

      const existing = neighborPool.get(candidate.passage.id);
      if (!existing || neighborScore > existing.score) {
        neighborPool.set(candidate.passage.id, {
          passageId: candidate.passage.id,
          pageNumber: candidate.passage.pageNumber,
          text: candidate.passage.text,
          score: Number(neighborScore.toFixed(3)),
          matchedKeywords: matchedTags,
          retrievalSource:
            candidate.exceptionScore >= 1.3 ? 'exception' : 'neighbor',
        });
      }
    }
  }

  // --- Stage 3: Document-Wide Contradiction / Exception Search ---
  // Catches general exceptions or limitations located in a different section of the PDF
  // (e.g., an Exclusions clause or separate restricting article).
  if (isAbsolutistClaim || claimRefs.length > 0) {
    for (const item of tokenizedPassages) {
      if (
        item.isToc ||
        item.exceptionScore < 1.3 ||
        selectedById.has(item.passage.id) ||
        neighborPool.has(item.passage.id)
      ) {
        continue;
      }

      let refBonus = 0;
      for (const ref of claimRefs) {
        refBonus += passageMatchesClaimReference(item.passage, ref);
      }

      const matchedTerms: string[] = [];
      for (const [stem, meta] of queryTerms.entries()) {
        if (item.tf.has(stem)) {
          matchedTerms.push(meta.display);
        }
      }

      // Require either a reference match or at least 2 topic terms alongside exception markers
      if (refBonus === 0 && matchedTerms.length < 2) {
        continue;
      }

      const exceptionPassScore =
        item.exceptionScore * 1.15 + refBonus + matchedTerms.length * 0.65;

      neighborPool.set(item.passage.id, {
        passageId: item.passage.id,
        pageNumber: item.passage.pageNumber,
        text: item.passage.text,
        score: Number(exceptionPassScore.toFixed(3)),
        matchedKeywords: [...matchedTerms.slice(0, 4), 'exception/restriction'],
        retrievalSource: 'exception',
      });
    }
  }

  // --- Final Merge: combine anchors + highest-value exception/neighbour passages ---
  const rankedNeighbors = Array.from(neighborPool.values()).sort(
    (a, b) => b.score - a.score || a.pageNumber - b.pageNumber
  );

  // Fill remaining slots prioritizing exception/neighbour passages first, then extra primary hits
  const neighborQuota = Math.max(topK - selectedById.size, 0);
  for (const nb of rankedNeighbors.slice(0, neighborQuota)) {
    if (selectedById.size >= topK) break;
    selectedById.set(nb.passageId, nb);
  }

  for (const extra of primaryCandidates.slice(anchorBudget)) {
    if (selectedById.size >= topK) break;
    if (!selectedById.has(extra.passageId)) {
      selectedById.set(extra.passageId, {
        passageId: extra.passageId,
        pageNumber: extra.pageNumber,
        text: extra.text,
        score: extra.score,
        matchedKeywords: extra.matchedKeywords,
        retrievalSource: 'keyword',
      });
    }
  }

  return Array.from(selectedById.values());
}
