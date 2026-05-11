# RCA: "Start Analysis" fails at ZIP upload step

## What happened

User uploaded 24 PDFs (~239 pages, JS GLOBE case). All 24 individual files uploaded fine, file records inserted, ZIP built locally — but the ZIP upload to Storage failed:

```
✓ Created ZIP file, size: 104437 KB   ← ~102 MB
☁️ Uploading ZIP to storage...
POST .../storage/v1/object/case-files/.../case_..._1778477716615.zip → 400 Bad Request
❌ Failed to upload ZIP: The object exceeded the maximum allowed size
```

## Root cause

The merged ZIP is **~102 MB**. The `case-files` Storage bucket has **no `file_size_limit` override**, so it falls back to the **Supabase project's global upload limit (50 MB)**. The 24 PDFs individually upload (each is well under 50 MB), but the combined ZIP blows past it.

Verified directly against `storage.buckets`:

| bucket | file_size_limit |
|---|---|
| case-files | `null` (uses 50 MB global default) |
| result-files | 524 288 000 (~500 MB) ← already raised |
| support-attachments | `null` |
| shared-fund-trails | `null` |

So `result-files` was lifted previously for the same reason, but `case-files` was missed. This is exactly the constraint flagged in memory `architecture/supabase-storage-upload-constraints` (50 MB global cap on direct PUTs).

The unrelated `app_settings 406` log (`maintenance_mode` row missing) is harmless noise — `.single()` failing on 0 rows; the hook already defaults to `{enabled: false}`. Not part of the failure.

## Fix

Raise the `case-files` bucket `file_size_limit` to **524 288 000 bytes (500 MB)**, matching `result-files`. This is a one-line migration on `storage.buckets` and requires no frontend code changes — the existing `uploadInput.ts` flow will succeed for ZIPs up to 500 MB.

```sql
UPDATE storage.buckets
SET file_size_limit = 524288000   -- 500 MB
WHERE id = 'case-files';
```

## Why not change frontend instead

- Streaming/chunked upload would require switching to `tus-js-client` (resumable uploads) — bigger refactor, and Supabase JS PUT still respects the bucket cap.
- Splitting into multiple ZIPs breaks the backend contract (it expects one ZIP per job).
- Raising the bucket limit is the correct, minimal change and is already the precedent set by `result-files`.

## Optional follow-ups (not in this plan, flag only)

1. Add a clearer client-side error toast when ZIP > bucket limit, instead of the raw "exceeded the maximum allowed size".
2. Seed an `app_settings` row for `maintenance_mode` so the 406 log stops appearing (cosmetic).

## Files / changes

- New migration: `supabase/migrations/<ts>_raise_case_files_bucket_limit.sql` — single UPDATE statement above.
- No application code changes.
