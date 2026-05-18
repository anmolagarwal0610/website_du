## RCA

### Issue 1 — Duplicate "Results Ready" timeline entries

Every job that finishes inserts **two** `analysis_ready` events ~1 second apart. Verified via `events` table for the current case — each job_id has two rows:

- One from the DB RPC `handle_result_upload` (migration `20260512105441…`, line 136), payload contains `source: 'handle_result_upload_rpc'`, `result_file_id`, `artifact_count`, etc. Fired when the backend uploads the result via the secure-storage RPC.
- One from `supabase/functions/job-webhook/index.ts` line 374, payload contains `stage` (the task name). Fired when the backend posts the SUCCEEDED webhook.

Both code paths are now active for every secure-storage run, so the timeline shows "Results Ready" twice on every successful job (initial and Add-Files re-run alike). The legacy `payload.url` code path (no `result_file_id`) does NOT have the RPC, so it still needs its event.

### Issue 2 — Original Excel replaced after Add-Files re-run (PDFs unaffected)

Confirmed from code:

- `CaseUpload.loadPreExistingFiles` (lines 415–433) seeds `files` state with the parsed `raw_transactions_*.xlsx` extracted from the previous result ZIP, **renamed back to the original base name** via `listPreviousRawEntries` (`displayName = parsed.base`).
- On Run, the entire `files` array (pre-existing + new) is passed to `uploadInput`, which uploads every file with `upsert: true` to `${userId}/${caseId}/${sanitizedName}` (`uploadInput.ts` line 58).
- Result: the original Excel object in `case-files` storage is **overwritten** by the backend-parsed raw_transactions copy. The DB `case_files` row still points at the same path, so the eye/download buttons silently serve the parsed version instead of the user's original upload.
- PDFs are unaffected because PDFs are never extracted into pre-existing files (only `raw_transactions_*.xlsx` are), so they're not in the upload list and the original PDF storage objects remain untouched.

The ZIP that ships to the backend still needs to contain the pre-existing raw transactions — the backend uses them to reprocess — so the fix is to keep them in the ZIP **without re-uploading them to per-file storage**.

---

## Plan

### Fix 1 — Single "Results Ready" event per job

**File:** `supabase/functions/job-webhook/index.ts` (around lines 374–388)

Only insert the webhook-side `analysis_ready` event when the secure-storage RPC did not run, i.e. when `payload.result_file_id` is absent. Concretely, wrap the insert in:

```ts
if (!payload.result_file_id) {
  // legacy URL path — RPC didn't fire, so we own the event
  await supabase.from("events").insert({ ... });
}
```

For initial-parse and parse-statements/final-analysis runs that go through the RPC (the current default), the single RPC-emitted event remains and contains all the same data the UI needs (`stage` is reconstructable from `payload.task`, but the UI only checks `stage === 'initial-parse'` — we'll also add `stage: payload.task` to the RPC event payload from the webhook side by simply continuing to read `payload.task` since the RPC payload already includes `file_type` and `artifact_count`). The UI title helper already falls back to "Results Ready" for any non-initial-parse `analysis_ready`, so no UI change is required for final-analysis/parse-statements. For initial-parse we will pass the task through to the RPC call so the event still distinguishes the HITL stage — verify `handle_result_upload` invocation site already forwards `file_type` such that initial-parse can be detected; if not, extend the RPC payload to include `stage: task` (one-line migration to `jsonb_build_object`). Will inspect the call site first and only add the migration if needed.

### Fix 2 — Preserve original Excel objects on Add-Files re-runs

Goal: pre-existing files must end up inside the ZIP sent to the backend but must **not** overwrite the original storage object.

**Files:**
- `src/lib/uploadInput.ts`
- `src/hooks/useStartJob.ts`
- `src/pages/app/CaseUpload.tsx`

Changes:
1. Tag pre-existing entries. In `CaseUpload.tsx` already has `FileItem.isPreExisting`. When building `uploadFiles` for `startJobFlow`, pass a parallel `preExistingFlags: boolean[]` (or wrap as `{ file, preExisting }[]`).
2. Thread the flag through `startJobFlow` → `uploadInput`. Add an optional `preExisting?: boolean[]` parameter to `uploadInput`.
3. In `uploadInput` STEP 2 (per-file upload loop), skip the `storage.upload` call when `preExisting[i] === true`. Still include the file in the ZIP (STEP 5) so the backend keeps receiving the full payload. Also skip these entries when computing `uploadedFiles` for the (already-skipped) `addFiles` insertion in add-files mode.
4. No DB changes — `case_files` rows for pre-existing files were never deleted, and the original storage objects remain in place, so the eye/download buttons resolve correctly.

### Out of scope (explicitly not touched)

- `RetryAnalysisDialog`, POI card hiding, cleanup-storage cron, and the artifact-based result flow — all left as-is.
- No changes to backend worker, since the ZIP it receives is unchanged.

### Validation

- After Fix 1: trigger a parse-statements run and confirm a single `analysis_ready` row per `job_id` in `events` and one "Results Ready" entry in the Timeline.
- After Fix 2: re-run a case (containing both PDF and Excel originals) via Add-Files without any actual additions; download/preview each original from CaseDetail and CaseAnalysisResults and confirm the Excel is byte-identical to the initial upload.
