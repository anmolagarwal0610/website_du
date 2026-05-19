## Root cause

The Merge flag/tooltip on the results page is rendered from `cases.merge_config` (see `CaseAnalysisResults.tsx` line 1406 and `CaseDetail.tsx` line 60, both via `src/utils/mergeConfig.ts`). On every Add-Files re-run, `CaseUpload.tsx` rebuilds this JSON from scratch from `files[].mergeParentName` and writes it back — which silently drops the previous merges.

Why the previous merges aren't in `files[]` during a re-run:

1. `loadPreExistingFiles` (lines 362–550) only reconstructs `preExistingFiles` from `raw_transactions_*.xlsx` entries inside the result ZIP. For a merged group, the backend produces a single `raw_transactions` artifact under the **primary's** name. The sub-files no longer exist as separate raw artifacts and therefore never appear in `preExistingFiles`.
2. Lines 484–504 try to re-apply `mergeParentName` by looking up `sub → primary` from the loaded `merge_config`, but since the sub-file rows aren't in `preExistingFiles`, the loop never sets `mergeParentName` for the old merges.
3. In `handleStartAnalysis`, `primaryToSubs` (lines 640–648) is built strictly from `files[].mergeParentName`, so it contains only the **new** merge the user just created in this re-run.
4. The persistence branch (lines 699–728) then runs with `primaryToSubs.size > 0`, sets `shouldUpdate = true`, and overwrites `cases.merge_config` with just the new merge. The old merge is gone, so the UI shows no Merge flag on it anymore.

PDFs don't hit this bug because there is no "merge into one file" UI for PDFs — only the Excel re-run path produces nested merges across runs, so only Excel re-runs hit the overwrite.

## Fix

Make the persistence step in `CaseUpload.tsx` an **append/merge** instead of a replace.

Steps:

1. Before writing to `cases.merge_config`, read the existing `case_.merge_config` (already available on the loaded case row, no extra fetch needed).
2. Build a `mergedConfig` by combining:
  - The previous `merges[]` from DB (as the base), with
  - The new `primaryToSubs` built from `files[].mergeParentName` (this run's user intent).
   Combination rules (case-insensitive on sanitized names):
  - If a `primary` exists in both, union the `sub_files` lists (dedupe).
  - If a `primary` exists only in DB, keep it as-is.
  - If a `primary` exists only in the current run, add it.
  - Honor `userExplicitlyUnmerged`: when the user removes a sub-file or detaches it from its parent in this session (tracked via `originalMergeMap`), drop that sub from the merged result; if a primary ends up with zero sub_files, drop the primary entry too.
3. Persist `mergedConfig` (or `null` when it becomes empty after unmerges) to `cases.merge_config`.
4. Also write the **same** `mergedConfig` into the `merge_config.json` file added to `configFiles` (lines 649–663) so the backend ZIP stays consistent with the DB. Keep emitting the file whenever `mergedConfig` has at least one entry, not only when this run produced new merges.
5. Leave the result-ZIP-reconstruction path (lines 435–505) untouched; the DB is now the durable source of truth and `CaseUpload.tsx` already falls back to it for display.

No schema change. No backend change. No other call sites need updates because every consumer (`CaseDetail`, `CaseAnalysisResults`, `ExcelViewer`, `EditGroupedNamesDialog`) already reads `cases.merge_config` through the helpers in `src/utils/mergeConfig.ts`.

## Validation

1. Create a case with files A, B, C and merge B into A. Run analysis. Confirm Merge flag on A with tooltip listing B. Inspect `cases.merge_config` — should contain `{primary: A, sub_files: [B]}`.
2. Add Files: upload D, E and merge E into D. Re-run.
3. Open Results — both A (with B) and D (with E) must show the Merge flag and correct tooltip.
4. Check DB: `cases.merge_config.merges` length === 2, both groups intact.
5. Regression: Add Files again, this time explicitly unmerge B from A (via the uploader UI). Re-run. Confirm A loses the Merge flag, D still has it, DB row reflects only `{primary: D, sub_files: [E]}`.