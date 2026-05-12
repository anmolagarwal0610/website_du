## Goal

Let the Python worker upload large result ZIPs **directly to Supabase Storage** (bypassing Edge Function body-size limits), then call a single Postgres RPC to register the file in `result_files` and mark the job `SUCCEEDED`. Keep the existing webhook + frontend flow working untouched.

## Findings from current code

- Frontend job status enum (`src/types/job.ts`): `'PENDING' | 'RUNNING' | 'STARTED' | 'SUCCEEDED' | 'FAILED'`. The success string is `**SUCCEEDED**` — that's what the new RPC must set.
- Existing secure result flow (`supabase/functions/upload-result-file/index.ts` + `job-webhook`):
  - Uploads to bucket `**result-files**` (NOT `case-files`).
  - Path pattern: `${user_id}/${case_id}/${file_type}_${timestamp}.zip`.
  - Marks previous `result_files` rows for same `case_id` + `file_type` as `is_current = false`.
  - Inserts a new `result_files` row with `is_current = true`, returns its id.
  - `job-webhook` then sets the case to `Ready` and (when `result_file_id` is present) skips `result_zip_url`, signaling frontend to use `get-result-file` for a signed URL.
- `result_files` table has RLS but **no INSERT/UPDATE/DELETE policies** — only the service role can write. Good: the RPC will run as `SECURITY DEFINER`, so it bypasses RLS safely.
- Storage RLS on `result-files`: service role already bypasses RLS (it always does on storage). No policy change is required for the worker to upload using the service key.

## Heads-up on your spec (please confirm)

1. **Bucket name** — your pasted Python uses `from_("case-files")`, but every existing piece of the result pipeline uses `**result-files**`. Uploading results into `case-files` would break `get-result-file`, `cleanup-storage`, the storage dashboard categorization, and the retention cron. I will write the RPC + worker example against `**result-files**` unless you tell me otherwise.
2. **Job success string** — confirmed as `SUCCEEDED` (matches `JobStatus` and the webhook).
3. The RPC will *not* call the webhook. After the worker uploads + RPCs, it should still POST to `job-webhook` with `{ status: "SUCCEEDED", result_file_id, ... }` so the case transitions to `Ready` (today's contract). Otherwise the case stays `Processing`. If you'd rather the RPC also flip `cases.status → 'Ready'` in one shot, say so and I'll fold that in.

## Plan

### 1. New SQL migration — `handle_result_upload` RPC

```sql
CREATE OR REPLACE FUNCTION public.handle_result_upload(
  p_job_id   uuid,
  p_case_id  uuid,
  p_user_id  uuid,
  p_file_path text,
  p_file_type text DEFAULT 'result_zip'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, storage
AS $$
DECLARE
  v_size       bigint;
  v_file_name  text;
  v_result_id  uuid;
BEGIN
  -- Pull size + name from the uploaded storage object (must already exist)
  SELECT COALESCE((metadata->>'size')::bigint, 0),
         split_part(name, '/', array_length(string_to_array(name, '/'), 1))
    INTO v_size, v_file_name
    FROM storage.objects
   WHERE bucket_id = 'result-files'
     AND name = p_file_path;

  IF v_file_name IS NULL THEN
    RAISE EXCEPTION 'Storage object not found at result-files/%', p_file_path;
  END IF;

  -- Demote previous current rows for this case + file_type
  UPDATE public.result_files
     SET is_current = false
   WHERE case_id = p_case_id
     AND file_type = p_file_type
     AND is_current = true;

  -- Insert new metadata row
  INSERT INTO public.result_files (
    case_id, user_id, job_id, storage_path,
    file_name, file_size_bytes, file_type, is_current, expires_at
  )
  VALUES (
    p_case_id, p_user_id, p_job_id, p_file_path,
    v_file_name, v_size, p_file_type, true, NULL
  )
  RETURNING id INTO v_result_id;

  -- Flip the job to SUCCEEDED for backward compatibility with the frontend
  IF p_job_id IS NOT NULL THEN
    UPDATE public.jobs
       SET status         = 'SUCCEEDED',
           result_file_id = v_result_id,
           updated_at     = now()
     WHERE id = p_job_id;
  END IF;

  RETURN v_result_id;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_result_upload(uuid, uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.handle_result_upload(uuid, uuid, uuid, text, text) TO service_role;
```

Why these choices:

- `SECURITY DEFINER` + `service_role`-only EXECUTE → only the worker (with the service key) can call it. No client-side privilege escalation risk.
- Reads `size` from `storage.objects` so the worker doesn't need to send it; matches what the edge function records today.
- `is_current` rotation mirrors the existing edge function behavior, so `get-result-file` keeps returning the right file.
- Status set to `'SUCCEEDED'` (the string the frontend already subscribes to via `useStartJob`/`subscribeJob`).

### 2. Storage RLS — no change needed

The `result-files` bucket already lets `service_role` read/write (bypasses RLS). No new policies. (If you insist on `case-files`, I'll add a separate write policy; not recommended.)

### 3. No frontend changes

The frontend already handles the "secure storage" branch via `result_file_id` + `get-result-file`. Once the worker calls `handle_result_upload` and then hits `job-webhook` with `result_file_id`, the existing UI flow lights up unchanged.

### 4. Worker usage (reference, not a code change in this repo)

```python
storage_path = f"{user_id}/{case_id}/result_zip_{int(time.time()*1000)}.zip"

with open(source_file_path, "rb") as f:
    supabase.storage.from_("result-files").upload(    # <-- result-files, not case-files
        path=storage_path,
        file=f,
        file_options={"content-type": "application/zip", "x-upsert": "true"},
    )

result_file_id = supabase.rpc("handle_result_upload", {
    "p_job_id":   job_id,
    "p_case_id":  case_id,
    "p_user_id":  user_id,
    "p_file_path": storage_path,
    "p_file_type": "result_zip",
}).execute().data

# Then notify the webhook so the case flips to Ready:
# POST {BACKEND_WEBHOOK} /functions/v1/job-webhook  with HMAC-signed body containing result_file_id.
```

## Files touched

- **New**: `supabase/migrations/<ts>_handle_result_upload_rpc.sql` — the function above + grants.
- No code changes to edge functions, frontend, or RLS.

## Backward compatibility

- Existing `upload-result-file` edge function keeps working for small files.
- Existing webhook flow keeps working; new RPC just lets the worker pre-create the `result_files` row before posting to the webhook.
- Job status string stays `SUCCEEDED` so `useStartJob` / `subscribeJob` keep firing.

## Confirm before I implement

1. OK to use `**result-files**` bucket (recommended) instead of `case-files`?   
YES,  use `result-files`
2. OK that the RPC sets only `jobs.status = 'SUCCEEDED'` and leaves `cases.status` to the webhook (current contract)? Or should the RPC also set the case to `Ready`?   
**Yes, please fold the case status update into the RPC.** To maintain consistency, the RPC should set `cases.status` to `'Ready'` (or whatever string my current contract uses for 'Ready') at the same time it updates the job status. This ensures the UI reflects the completion immediately after the database registration