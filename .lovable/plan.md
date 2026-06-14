# Refactor: Storage Paths Instead of Signed URLs for Job Creation

## Goal
Stop generating expiring signed URLs when handing a ZIP off to the FastAPI backend. Send the raw Supabase storage path (`userId/sessionId/file.zip`) under a new `storagePath` key. The backend now downloads via the service-role key.

## Scope (what gets touched)

### Frontend — primary upload + job creation flow
1. **`src/lib/uploadInput.ts`**
   - Stop calling `createSignedUrl` for the input ZIP.
   - Change return shape from `{ zipPath, signedUrl }` → `{ storagePath }`.
   - Keep saving `input_zip_url = zipPath` on `cases` (already a path — unchanged).

2. **`src/lib/startJob.ts`**
   - Rename parameter `signedUrl` → `storagePath`.
   - Persist `jobs.input_url = storagePath` (column kept as-is to avoid a migration; it now stores a path).
   - POST body to `${backendUrl}/jobs/pickup` becomes:
     ```json
     { "job_id", "task", "storagePath", "sessionId", "userId" }
     ```
     (drop `zipUrl`).

3. **`src/hooks/useStartJob.ts`**
   - Consume the new `{ storagePath }` return and pass it to `startJob`.

### Frontend — admin retry path
4. **`src/pages/app/AdminCases.tsx`** (`handleRetry`)
   - Remove the `createSignedUrl` call. Resolve `pathToSign` exactly as today (handles legacy http(s) `input_zip_url` values), then pass that **path** directly to `startJob(task, pathToSign, ...)`.
   - Legacy rows whose `input_zip_url` is still a full signed URL: extract the storage path with the existing regex; if extraction fails, surface a clear error ("Re-upload required — legacy signed URL").

### Edge Functions that call the backend
5. **`supabase/functions/initial-parse-files/index.ts`**
   - Drop the `createSignedUrl(pdfZipPath, 3600)` block.
   - POST body to backend `/initial-parse/` (and the support-ticket payload on failure) sends `storagePath: pdfZipPath` instead of `zipUrl`.

6. **`supabase/functions/final-analysis-files/index.ts`**
   - Drop the `createSignedUrl(finalZipPath, 3600)` block.
   - POST body to backend `/final-analysis/` (and the support-ticket payload on failure) sends `storagePath: finalZipPath` instead of `zipUrl`.

### Edge Function that receives the backend webhook
7. **`supabase/functions/job-webhook/index.ts`**
   - The CSV-extract helper currently does `fetch(zipUrl)` on `payload.input_url`. After the change, `input_url` is a storage path, not a URL.
   - Update it to download via `supabase.storage.from('case-files').download(storagePath)` using the service role key (already available in this function).
   - Keep a backward-compat branch: if the value starts with `http://`/`https://`, fall back to `fetch` so in-flight jobs created before the deploy still succeed.

### What we intentionally do NOT touch
- `get-result-file`, `get-result-artifacts`, `CaseAnalysisResults`, `CaseDetail`, `RaiseTicket`, `CaseReview` — these generate signed URLs for **browser** downloads/previews of result/CSV/attachment files. The backend isn't involved. Leave them alone.
- DB schema: `jobs.input_url` and `cases.input_zip_url` columns stay; their semantics are already path-shaped in `cases`, and we simply stop putting URLs in `jobs.input_url`.
- `send-support-ticket` still accepts `zipUrl` for the admin email body — we'll pass the storage path through under the same key (it's just a string the email renders).

## Backend payload contract (after change)
```json
POST {BACKEND_API_URL}/jobs/pickup
{
  "job_id": "uuid",
  "task": "initial-parse" | "final-analysis" | "parse-statements",
  "sessionId": "case-uuid",
  "storagePath": "user_789/case_123/case_<id>_<ts>.zip",
  "userId": "user_789"
}
```
Same `storagePath` key on `/initial-parse/` and `/final-analysis/` endpoints invoked from the two edge functions.

## Rollout / compatibility notes
- Single deploy: frontend + 3 edge functions ship together.
- `job-webhook` retains URL fallback for ~1 job cycle so any job that was started right before the deploy still completes.
- No DB migration required.

## Verification
- Start a fresh analysis end-to-end (initial-parse → review → final-analysis) and confirm backend logs show successful downloads via service role.
- Admin "Retry" on an old case: confirm path extraction works and backend picks the job up.
- Backend webhook arrives → `job-webhook` extracts CSVs successfully from storage path.
