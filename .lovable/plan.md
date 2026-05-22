# Why the buttons disappear — root-cause analysis

The results page draws one row per entry in `case_files` and, for each, looks for three artifacts inside the result ZIP:

- `raw_transactions_{base}.xlsx` — Raw button
- `summary_{base}.xlsx` — Summary button
- `poi_flows_per_file_sankeys/sankey_{base}.{ext}.html` — Graph button

Matching lives in `src/pages/app/CaseAnalysisResults.tsx` (lines ~1090–1160):
- Raw / Summary use **exact case-insensitive** match on the base name.
- Graph uses a **normalized** match (lowercased, all non-alphanumerics stripped).

The mismatch comes from a split in our upload pipeline (`src/lib/uploadInput.ts`):
- The **ZIP entry** is added with the **original** filename → backend uses original to name `raw_transactions_*`, `summary_*`, `sankey_*`.
- The **DB row** in `case_files` is inserted with the **sanitized** filename (spaces/`[]{}^%\`><~#|` → `_`, collapsed, trimmed).

So `originalFile.file_name` (sanitized) often does not match the backend-produced base (original). That breaks the exact match (Raw/Summary) and, for long names, even the normalized match (Graph), because the backend truncates extremely long filenames to stay under the filesystem 255-char limit while the DB row keeps the long name.

## Top 10 candidate causes

1. DB stores sanitized name, ZIP ships original name → backend artifact names ≠ `originalFile.file_name`.
2. Backend truncates very long artifact filenames; frontend compares full untruncated base → no normalized match either.
3. Parentheses / `(1)` style suffix preserved by `sanitizeFilename` but sometimes stripped by backend's own slugger.
4. Spaces in original filename converted to `_` by DB sanitizer but kept as spaces in ZIP entry → backend output may use either.
5. Multi-file uploads where some files were pre-existing (`preExisting=true`) and re-added with different casing/sanitization, leaving stale `case_files` rows for the new run.
6. `addFiles` inserts duplicates instead of replacing on re-run, so rows reference an older sanitized name that no longer matches new artifacts.
7. Sankey folder path: backend nests under `poi_flows_per_file_sankeys/` but ZIP may also have `sankey_*.html` at root in some runs — current parser only reads the folder.
8. Sankey filename embeds the extension (`sankey_FOO.xlsx.html`); for PDFs backend produces `sankey_FOO.pdf.html` — the `.replace(/\.(xlsx|pdf|csv)$/i, "")` only strips one trailing ext, which fails when the filename itself contains a dot (e.g. `... (1).pdf` → key becomes `... (1)` and the normalized lookup still works, but exact-key lookup fails).
9. `lastSeen`/cache: stale cached `analysisData` from a previous run still rendered after a re-run.
10. Artifact-zip adapter (`tryOpenArtifactZip`) returns a different key shape than legacy ZIP, so the same matcher behaves differently between the two storage backends.

## Two most probable causes (and why)

**A. DB-vs-ZIP filename divergence (causes 1 + 4 + 3).**
Reproduces both reports:
- The long PDF (`Account_Statement…_(1).pdf`) sanitized to almost the same name, so Raw/Summary exact-match still worked, but the very long base exceeded the backend's safe length for the nested `sankey_*.html` path and that file was renamed/truncated, breaking even the normalized Graph match.
- The 8-PDF run had filenames with spaces/specials that the DB sanitized but the backend kept (or vice-versa), so every row failed exact match → no Raw/Summary/Graph buttons, even though the ZIP contained everything.

**B. Backend truncation of very long artifact paths (cause 2 + 8).**
Independently explains why the single long-name PDF lost only the Graph button while keeping Raw/Summary: nested path `poi_flows_per_file_sankeys/sankey_<very-long>.pdf.html` is closer to the 255-char limit than top-level `raw_transactions_<very-long>.xlsx`, so only the sankey filename gets shortened.

# Fix strategy (no behavior changes elsewhere)

Goal: make the frontend matcher tolerant to (a) sanitization differences and (b) backend truncation, without touching the upload pipeline, backend, or any other flow.

### 1. Single source of truth for the comparison key
Introduce one helper used by **all three** lookups (Raw, Summary, Sankey):

```text
canonicalKey(name):
  strip trailing .pdf/.xlsx/.xls/.csv (case-insensitive, once)
  lowercase
  replace any run of [^a-z0-9] with ""   // unifies spaces, _, -, (, ), .
```

Apply to:
- `originalFile.file_name` (DB / sanitized)
- The base extracted from `raw_transactions_*`, `summary_*`
- The sankey key extracted from `poi_flows_per_file_sankeys/sankey_*.html`

This alone fixes the 8-PDF "nothing shows" case and the parenthesis/space variants.

### 2. Length-tolerant fallback for truncation
After the exact canonical-key compare fails, attempt a **prefix** match:
- If `zipKey.startsWith(originalKey)` **or** `originalKey.startsWith(zipKey)` **and** the shorter side is at least, say, 32 chars (avoid false positives on short names), accept it.
- Only one zip artifact may match a given original; if more than one candidate matches, prefer the longest common prefix to keep determinism.

This recovers the long-filename Graph button without affecting short-name cases.

### 3. Sankey extension stripping is one-shot today
Switch the sankey-key derivation to use the same `canonicalKey()` helper instead of the ad-hoc `.replace(/\.(xlsx|pdf|csv)$/i, "")` chain so embedded dots in filenames (`Foo (1).pdf`) no longer poison the key.

### 4. Diagnostics (cheap, dev-only)
When a row ends up with all three fields `null`, `console.warn` once with `originalFile.file_name`, the computed canonical key, and the first few zip basenames — so the next regression is one log line away.

### 5. Out of scope on purpose
- No changes to `uploadInput.ts` (don't risk breaking add-files / passwords / pre-existing-file flows).
- No changes to backend or to `case_files` insertion (don't risk RLS / page-counting / mismatch-alert flows).
- No changes to the Graph / Raw / Summary viewers themselves; we only change which zip entry is handed to them.

## Files to touch
- `src/pages/app/CaseAnalysisResults.tsx` — replace the three matcher blocks (~lines 1013–1041 and 1090–1160) with `canonicalKey` + prefix fallback. Single function, ~25 lines.

## Validation checklist
- Existing case with short filenames (`aa.pdf`) — Raw/Summary/Graph still appear.
- Reopen the long-name PDF case — Graph button now appears alongside Raw/Summary.
- Reopen the 8-PDF case — all three buttons appear for every row.
- Cases with `(1)`, spaces, mixed case in original names — all three buttons appear.
- Re-run via "Add or Remove Files" — buttons still appear after the new ZIP arrives.
- Artifact-zip path (`tryOpenArtifactZip`) — same matcher runs, so behavior is consistent.
- No console errors; the `Files Processed` KPI, mismatch-alert, and report-data flows are untouched.
