/**
 * Header keyword constants and matching logic for Excel/CSV file header detection.
 * Uses regex + priority scoring — mirrors backend COLUMN_PATTERNS so FE and BE
 * accept the same header variants.
 */

export const REQUIRED_HEADERS = ['date', 'description', 'debit', 'credit', 'balance'] as const;
export type RequiredHeader = typeof REQUIRED_HEADERS[number];

export const HEADER_LABELS: Record<RequiredHeader, string> = {
  date: 'Date',
  description: 'Description',
  debit: 'Debit',
  credit: 'Credit',
  balance: 'Balance',
};

// Minimum score for a match to be accepted. Matches the lowest score used in
// COLUMN_PATTERNS below; anything with score >= 25 is a real BE-supported alias.
const MIN_SCORE = 25;

type PatternEntry = { pattern: RegExp; score: number };
type PatternConfig = { patterns: PatternEntry[]; priority: number };

const p = (source: string, score: number): PatternEntry => ({
  pattern: new RegExp(source),
  score,
});

/**
 * Regex-based header patterns mirrored 1:1 from the backend COLUMN_PATTERNS.
 * Priority is used for greedy assignment ordering (lower first).
 */
export const COLUMN_PATTERNS: Record<RequiredHeader, PatternConfig> = {
  date: {
    priority: 1,
    patterns: [
      p(String.raw`^transaction[\s_-]?date$`, 100),
      p(String.raw`^txn[\s_-]?date$`, 95),
      p(String.raw`^trn[\s_-]?date$`, 95),
      p(String.raw`^tran[\s_-]?date$`, 95),
      p(String.raw`^txn[\s_-]?dt$`, 90),
      p(String.raw`^post[\s_-]?date$`, 85),
      p(String.raw`^posting[\s_-]?date$`, 84),
      p(String.raw`^pstd[\s_-]?dt$`, 83),
      p(String.raw`^date$`, 50),
      p(String.raw`^trans[\s_-]?date$`, 45),
      p(String.raw`^entry[\s_-]?date$`, 40),
      p(String.raw`^book[\s_-]?date$`, 35),
      p(String.raw`^value[\s_-]?date$`, 30),
    ],
  },
  description: {
    priority: 1,
    patterns: [
      p(String.raw`^narration$`, 100),
      p(String.raw`^description$`, 95),
      p(String.raw`^descriptions$`, 94),
      p(String.raw`^particulars?$`, 90),
      p(String.raw`^details?$`, 89),
      p(String.raw`^detail?$`, 88),
      p(String.raw`^transaction[\s_-]?particulars?$`, 85),
      p(String.raw`^transaction[\s_-]?details?$`, 80),
      p(String.raw`^txn[\s_-]?particulars?$`, 80),
      p(String.raw`^txn[\s_-]?details?$`, 79),
      p(String.raw`^tran[\s_-]?details?$`, 79),
      p(String.raw`^tran[\s_-]?particulars?$`, 78),
      p(String.raw`^txn[\s_-]?remarks?$`, 76),
      p(String.raw`^tran[\s_-]?remarks?$`, 75),
      p(String.raw`^remarks?$`, 70),
      p(String.raw`^trans[\s_-]?desc$`, 60),
      p(String.raw`^txt[\s_-]?txn[\s_-]?desc?$`, 49),
      p(String.raw`^memo$`, 40),
    ],
  },
  debit: {
    priority: 2,
    patterns: [
      p(String.raw`^debit$`, 100),
      p(String.raw`^debits$`, 98),
      p(String.raw`^debit[\s_-]?\(?inr\)?$`, 95),
      p(String.raw`^debit[\s_-]?amount$`, 90),
      p(String.raw`^debit[\s_-]?amt$`, 85),
      p(String.raw`^withdrawal[\s_-]?amt$`, 84),
      p(String.raw`^withdrawal[\s_-]?amount$`, 82),
      p(String.raw`^withdrawals?[\s_-]?\(debits?\)$`, 82),
      p(String.raw`^dr$`, 80),
      p(String.raw`^dr[\s_-]?amount$`, 75),
      p(String.raw`^dr[\s_-]?amt$`, 70),
      p(String.raw`^withdrawal[s]?$`, 65),
      p(String.raw`^withdrawl[s]?$`, 60),
      p(String.raw`^amount[\s_-]?withdrawn$`, 55),
      p(String.raw`^debit[\s_-]?\(rs\.?\)$`, 50),
      p(String.raw`^debit[\s_-]?\(₹\)$`, 50),
      p(String.raw`^dr[\s_-]?\(?inr\)?$`, 45),
      p(String.raw`^paid[\s_-]?out$`, 40),
      p(String.raw`^money[\s_-]?out$`, 35),
      p(String.raw`^debit[\s_-]?\(outgoing[\s_-]?funds\)$`, 25),
    ],
  },
  credit: {
    priority: 2,
    patterns: [
      p(String.raw`^credit$`, 100),
      p(String.raw`^credits$`, 98),
      p(String.raw`^credit[\s_-]?\(?inr\)?$`, 95),
      p(String.raw`^credit[\s_-]?amount$`, 90),
      p(String.raw`^credit[\s_-]?amt$`, 85),
      p(String.raw`^deposit[\s_-]?amt$`, 84),
      p(String.raw`^deposit[\s_-]?amount$`, 83),
      p(String.raw`^deposits?[\s_-]?\(credits?\)$`, 82),
      p(String.raw`^cr$`, 80),
      p(String.raw`^cr[\s_-]?amount$`, 75),
      p(String.raw`^cr[\s_-]?amt$`, 70),
      p(String.raw`^deposit[s]?$`, 65),
      p(String.raw`^amount[\s_-]?deposited$`, 55),
      p(String.raw`^credit[\s_-]?\(rs\.?\)$`, 50),
      p(String.raw`^credit[\s_-]?\(₹\)$`, 50),
      p(String.raw`^cr[\s_-]?\(?inr\)?$`, 45),
      p(String.raw`^paid[\s_-]?in$`, 40),
      p(String.raw`^money[\s_-]?in$`, 35),
      p(String.raw`^credit[\s_-]?\(incoming[\s_-]?funds\)$`, 25),
    ],
  },
  balance: {
    priority: 1,
    patterns: [
      p(String.raw`^balance$`, 100),
      p(String.raw`^closing[\s_-]?balance$`, 95),
      p(String.raw`^eod[\s_-]?balance$`, 93),
      p(String.raw`^end[\s_-]?of[\s_-]?day[\s_-]?balance$`, 92),
      p(String.raw`^running[\s_-]?balance$`, 90),
      p(String.raw`^balance[\s_-]?\(?inr\)?$`, 85),
      p(String.raw`^available[\s_-]?balance$`, 80),
      p(String.raw`^line[\s_-]?balance$`, 75),
      p(String.raw`^balance[\s_-]?\(rs\.?\)$`, 70),
      p(String.raw`^bal$`, 50),
      p(String.raw`^bal[\s_-]?amt$`, 45),
    ],
  },
};

/**
 * Normalize a cell value for regex matching:
 * lowercase, trim, collapse whitespace, strip zero-width/control chars.
 * Do NOT strip _, -, (, ), ., ?, ₹, /, \ — patterns rely on these.
 */
export function normalizeHeader(value: string): string {
  return value
    .toLowerCase()
    // remove zero-width and control chars
    .replace(/[\u0000-\u001F\u007F\u200B-\u200D\uFEFF]/g, '')
    .trim()
    .replace(/\s+/g, ' ');
}

function scoreCell(cell: string, header: RequiredHeader): number {
  const norm = normalizeHeader(cell);
  if (!norm) return 0;
  let best = 0;
  for (const { pattern, score } of COLUMN_PATTERNS[header].patterns) {
    if (pattern.test(norm) && score > best) best = score;
  }
  return best;
}

/**
 * Assign each required header to a column via greedy scoring.
 * Ordering: by priority (asc) then by best-available score (desc).
 */
function assignRow(row: string[]): Partial<Record<RequiredHeader, { colIndex: number; score: number }>> {
  // Build score matrix
  const scores: Record<RequiredHeader, number[]> = {
    date: [], description: [], debit: [], credit: [], balance: [],
  };
  for (const h of REQUIRED_HEADERS) {
    for (let i = 0; i < row.length; i++) scores[h][i] = scoreCell(row[i], h);
  }

  const used = new Set<number>();
  const result: Partial<Record<RequiredHeader, { colIndex: number; score: number }>> = {};

  // Determine assignment order: sort headers by (priority asc, maxScore desc)
  const order = [...REQUIRED_HEADERS].sort((a, b) => {
    const pa = COLUMN_PATTERNS[a].priority;
    const pb = COLUMN_PATTERNS[b].priority;
    if (pa !== pb) return pa - pb;
    const ma = Math.max(0, ...scores[a]);
    const mb = Math.max(0, ...scores[b]);
    return mb - ma;
  });

  for (const header of order) {
    let bestIdx = -1;
    let bestScore = 0;
    for (let i = 0; i < row.length; i++) {
      if (used.has(i)) continue;
      const s = scores[header][i];
      if (s >= MIN_SCORE && s > bestScore) {
        bestScore = s;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) {
      used.add(bestIdx);
      result[header] = { colIndex: bestIdx, score: bestScore };
    }
  }

  return result;
}

/**
 * Return { requiredHeader: originalColumnValue } if ALL 5 headers matched,
 * else null.
 */
export function matchHeaderRow(row: string[]): Record<RequiredHeader, string> | null {
  const assigned = assignRow(row);
  const mapping: Partial<Record<RequiredHeader, string>> = {};
  for (const h of REQUIRED_HEADERS) {
    const a = assigned[h];
    if (!a) return null;
    mapping[h] = row[a.colIndex];
  }
  return mapping as Record<RequiredHeader, string>;
}

/**
 * Partial matching for MapColumnsDialog: returns matched columns + list of
 * unmatched required headers.
 */
export function matchHeaderRowPartial(
  row: string[],
): {
  matched: Partial<Record<RequiredHeader, { value: string; colIndex: number }>>;
  unmatched: RequiredHeader[];
} {
  const assigned = assignRow(row);
  const matched: Partial<Record<RequiredHeader, { value: string; colIndex: number }>> = {};
  for (const h of REQUIRED_HEADERS) {
    const a = assigned[h];
    if (a) matched[h] = { value: row[a.colIndex], colIndex: a.colIndex };
  }
  const unmatched = REQUIRED_HEADERS.filter((h) => !matched[h]);
  return { matched, unmatched };
}
