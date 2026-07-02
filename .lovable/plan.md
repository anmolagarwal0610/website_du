## Part 1 — Fix "remove all files then add new ones" in Add/Remove Files flow

### Root cause

`src/pages/app/CaseUpload.tsx` lines 821–829 have a safety guard that aborts if `dbFilesToDelete.length >= originalDbFiles.length`. When the user removes every pre-existing file and adds new ones, this fires and throws — that's the "Failed to remove files" error in the screenshot. The guard was added to prevent silent data loss on a stuck UI, but it doesn't distinguish "user cleared everything by intent and added replacements" from "UI accidentally reported empty".

### Fix

Relax the guard so it only aborts when the resulting case would end up with **zero files**. Deleting everything is allowed as long as new files are being added in the same submission.

```ts
// current
if (dbFilesToDelete.length > 0 && dbFilesToDelete.length >= originalDbFiles.length) {
  throw new Error("Aborting: this would delete every file on the case…");
}

// after
const willHaveFilesAfterRun = newFiles.length > 0
  || files.some(f => f.isPreExisting); // any pre-existing kept
if (
  dbFilesToDelete.length > 0 &&
  dbFilesToDelete.length >= originalDbFiles.length &&
  !willHaveFilesAfterRun
) {
  throw new Error("Aborting: this would delete every file on the case. Please add at least one file.");
}
```

`canSubmit` already requires `files.length > 0`, so the Re-Run CTA stays inactive when the list is empty (current behaviour preserved). Once the user adds at least one replacement file, submission proceeds: old rows/storage objects are deleted first (Step A), new rows inserted (Step B), then the job starts (Step C).

&nbsp;

I was talking about the following error message which does not allow the case to re-run (check if this above fix is for the below error message):

Failed to submit analysis

Aborting: this would delete every file on the case.

Please re-load the page and try again. ....

No changes needed to `canSubmit` or the CTA disabled state — those already behave correctly.

---

## Part 2 — Regex + priority-based header detection

### Current logic (to be replaced)

`src/utils/headerKeywords.ts` normalizes each cell (`lowercase → trim → spaces to` _ `→ strip non-alphanumeric-underscore`) and does exact string membership in a keyword list. Only exactly-one match per required header is accepted; ambiguous or missing → `null`.

### New logic

Switch to the regex-with-priority scheme provided by the user, keeping the same public API (`matchHeaderRow`, `matchHeaderRowPartial`, `REQUIRED_HEADERS`, `HEADER_LABELS`) so the worker and `MapColumnsDialog` don't change.

#### Cell normalization (applied before regex match)

1. Lowercase.
2. Trim leading/trailing whitespace.
3. Collapse internal whitespace runs to a single space.
4. **Do NOT strip** `_`, `-`, `(`, `)`, `.`, `,`, `?`, `/`, `₹`, `\` — the new patterns rely on `_`, `-`, `(`, `)`, `.`, `?`, `₹`. Only strip control characters and Unicode zero-width chars.
5. Anchors `^…$` in patterns handle exact-match; `[\s_-]?` in patterns absorbs the separator variants, so we do not pre-normalize `_`/`-`/space away.

Example: `"TRAN_DATE"` → `"tran_date"` matches `^tran[\s_-]?date$` (score 95). `"Withdrawals (Debits)"` → `"withdrawals (debits)"` matches `^withdrawals?[\s_-]?\(debits?\)$` (score 82).

#### Per-header pattern lists

Merge the user-provided `COLUMN_PATTERNS` verbatim with any existing keywords not already covered. Missing from the new list that we should keep as low-priority fallbacks (converted to regex): 

- date: `value_date`, `book_date`, `entry_date`, `post_date` — already present.
- description: `memo`, `remarks`, `trans_desc`, `details` — already present. Add `^txt[\s_-]?txn[\s_-]?desc?$` from new list.
- debit: keep `^withdrawls?$` (misspelling), `paid_out`, `money_out` — already present.
- credit: keep `paid_in`, `money_in`, `amount_deposited` — already present.
- balance: keep `bal`, `bal_amt`, `available_balance`, `line_balance` — already present.

Add whats there in the message I sent and keep the existing ones as well.

Net: use the user's list as authoritative; no extra patterns need to be introduced beyond it.

#### Matching algorithm

```ts
type PatternEntry = { pattern: RegExp; score: number };
type PatternMap = Record<RequiredHeader, { patterns: PatternEntry[]; priority: number }>;

function scoreCell(cell: string, header: RequiredHeader): number {
  const norm = normalizeHeader(cell);
  let best = 0;
  for (const { pattern, score } of COLUMN_PATTERNS[header].patterns) {
    if (pattern.test(norm) && score > best) best = score;
  }
  return best; // 0 = no match
}
```

For a row:

1. Build a `score[header][colIndex]` matrix by scoring every cell against every header.
2. **Greedy assignment ordered by `priority` ascending, then by best available score descending**:
  - For each header in priority order (`date`, `description`, `balance` = 1 → `debit`, `credit` = 2), pick the highest-scoring unused column with `score > 0`. Ties broken by lower column index (leftward).
  - Mark that column used; move on.
3. A row is a valid header row iff **all 5 required headers get a column with score ≥ some threshold** (proposed: `>= 25`, matching the lowest user-supplied score). If any header has no candidate → return `null`.

`matchHeaderRow` returns the mapping (unchanged shape: `Record<RequiredHeader, originalCellValue>`) or `null`.

`matchHeaderRowPartial` uses the same greedy pass but returns partial results — headers that failed to match go into `unmatched`, matched ones into `matched` with the winning column index. This preserves `MapColumnsDialog` behaviour: dropdowns render only on unmatched slots.

#### Worker impact

`headerDetection.worker.ts` currently counts rows where `matchHeaderRow` returned non-null and calls it `'ok'` only when **exactly one row matches**. With regex scoring, more than one row could plausibly score all five headers (e.g. sub-header rows). To keep behaviour stable:

- Keep the "exactly one row matches" rule for `ok`; multiple matches → `anomaly` (same as today, forces user into the mapping dialog).
- No change to the `no-headers` / `single-column` / HTML-disguised branches.

### Files touched

- `src/utils/headerKeywords.ts` — replace `HEADER_KEYWORDS` with `COLUMN_PATTERNS` (regex + score + priority), rewrite `normalizeHeader`, `matchHeaderRow`, `matchHeaderRowPartial`. Keep exports and types identical.
- No changes to `MapColumnsDialog.tsx` or `headerDetection.worker.ts`.

### Open question for you before I code Part 2

Please confirm the **minimum acceptance score** for a match. Options:

- `>= 25` — accept every pattern in your list (permissive; matches things like `^credit[\s_-]?\(incoming[\s_-]?funds\)$`). these are codes in our BE so make sure the text is taken and match should be 100% with the list I provided.
- `>= 50` — drops the lowest-scored patterns (e.g. `date` bare `date`=50 stays; `paid_out`=40 is dropped).
- `>= 70` — strict; only strong matches auto-pass, everything else falls into the mapping dialog.

Default in the plan is **25** (accept anything you listed). Say the word if you'd like it stricter.