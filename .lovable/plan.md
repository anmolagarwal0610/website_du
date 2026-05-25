## Root cause assessment

### 1) Delete Case fails on some cases
The failing case has a `jobs.result_file_id -> result_files.id` foreign key. The existing `delete_case_storage_files()` trigger deletes `result_files` before clearing/deleting the referencing `jobs` rows, so Postgres blocks the delete with `23503`.

**Fix:** update the database cleanup function so case deletion first clears `jobs.result_file_id` for the case, then deletes `result_artifacts`, `result_files`, shared Fund Trail rows, storage objects, and finally lets normal `ON DELETE CASCADE` remove case child rows.

### 2) Raw/summary/graph buttons missing after replacing PDFs with XLSX using the same base names
The frontend currently builds each file row from `case_files`, then tries to match artifacts by canonical filename. Your logs show it is matching against `SHABNAM_STORE.xlsx`, but the ZIP/artifact listing sample is dominated by `POI_*.xlsx`; with around 1130 artifacts, the current artifact fetch can also be affected by Supabase's default 1000-row query limit. That can cause raw/summary/sankey files near the end of the artifact list to be absent from the frontend adapter even though they exist in the actual ZIP/storage.

There is also a rerun edge case: when old `.pdf` case file rows are deleted and new `.xlsx` rows with the same base names are added, artifact names may be produced from either the prior source inventory (`file_list.json`) or new upload names. Matching must tolerate same-base extension swaps without using unsafe substring matching.

**Fix:** make the result artifact Edge Function paginate all `result_artifacts` rows for a result file, not just the default first 1000. Then harden frontend file matching to index exact canonical base names with extension-insensitive matching between original files and `raw_transactions_*`, `summary_*`, and per-file sankey artifacts. This preserves the existing “no substring matching” rule.

### 3) Archive button placement
The archive/unarchive control exists in the header actions, but the flex layout can visually separate it from Delete.

**Fix:** wrap Archive/Unarchive and Delete in a compact right-aligned action group so Archive sits directly next to Delete.

## Implementation plan

1. **Database deletion fix**
   - Add a Supabase migration replacing `public.delete_case_storage_files()`.
   - In the trigger function, run cleanup in safe dependency order:
     - enable storage delete bypass via `set_config('storage.allow_delete_query', 'true', true)`
     - delete case/result/shared storage objects
     - delete `result_artifacts` for the case
     - set `jobs.result_file_id = NULL` for jobs on this case
     - delete `result_files` for the case
     - delete shared Fund Trail records and views
   - Keep the existing trigger name and behavior; only fix ordering and missing dependency cleanup.

2. **Result artifact pagination fix**
   - Update `supabase/functions/get-result-artifacts/index.ts` to fetch artifacts in pages using `.range()` until all rows are returned.
   - Apply optional `kinds` and `paths` filters to each paged query.
   - Keep auth/access checks unchanged.
   - Add logging for returned artifact count so future cases with 1000+ artifacts are diagnosable.

3. **Frontend matching hardening**
   - In `CaseAnalysisResults.tsx`, make artifact lookup use strict canonical base-name equality:
     - strip one known extension from both original file names and artifact base names
     - strip prefixes like `raw_transactions_`, `raw_transactions_overall_`, `summary_`, and `sankey_`
     - normalize case and non-alphanumeric separators
   - Support `raw_transactions_overall_*` as preferred raw artifact when both overall and plain raw files exist.
   - Keep prefix fallback only for long truncation cases, not general substring matching.
   - Improve diagnostics to show counts of raw/summary/sankey artifacts loaded, not just the first POI entries.

4. **Archive button placement**
   - In `CaseDetail.tsx`, adjust the header actions so Archive/Unarchive and Delete render inside the same right-aligned `flex` group with no unrelated spacing between them.

5. **Validation**
   - Run targeted checks for TypeScript/build-sensitive changes via the project’s automatic harness where available.
   - Verify the delete path no longer conflicts with `jobs_result_file_id_fkey` by checking the migration logic against the FK order.
   - Verify the matching logic handles `.pdf -> .xlsx` same-base reruns and 1000+ artifact result sets without relying on substring matching.