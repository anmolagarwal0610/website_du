CREATE OR REPLACE FUNCTION public.handle_result_upload(
  p_job_id    uuid,
  p_case_id   uuid,
  p_user_id   uuid,
  p_file_path text,
  p_file_type text DEFAULT 'result_zip'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, storage
AS $$
DECLARE
  v_size           bigint;
  v_file_name      text;
  v_result_id      uuid;
  v_existing_url   text;
BEGIN
  -- Look up the uploaded storage object (must already exist in result-files)
  SELECT COALESCE((metadata->>'size')::bigint, 0),
         split_part(name, '/', array_length(string_to_array(name, '/'), 1))
    INTO v_size, v_file_name
    FROM storage.objects
   WHERE bucket_id = 'result-files'
     AND name = p_file_path;

  IF v_file_name IS NULL THEN
    RAISE EXCEPTION 'Storage object not found at result-files/%', p_file_path;
  END IF;

  -- Demote previously current result rows for this case + file_type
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

  -- Move existing result_zip_url (if any) to previous_result_zip_url and mark Ready.
  -- Mirrors the job-webhook "secure storage" branch: do NOT set result_zip_url so
  -- the frontend uses get-result-file + result_file_id for a signed URL.
  SELECT result_zip_url INTO v_existing_url
    FROM public.cases
   WHERE id = p_case_id;

  UPDATE public.cases
     SET status                  = 'Ready',
         hitl_stage              = NULL,
         previous_result_zip_url = CASE
                                     WHEN v_existing_url IS NOT NULL
                                       THEN v_existing_url
                                     ELSE previous_result_zip_url
                                   END,
         result_zip_url          = NULL
   WHERE id = p_case_id;

  -- Audit event so the timeline reflects completion
  INSERT INTO public.events (case_id, type, payload)
  VALUES (
    p_case_id,
    'analysis_ready',
    jsonb_build_object(
      'job_id',         p_job_id,
      'result_file_id', v_result_id,
      'storage_path',   p_file_path,
      'file_type',      p_file_type,
      'source',         'handle_result_upload_rpc'
    )
  );

  RETURN v_result_id;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_result_upload(uuid, uuid, uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.handle_result_upload(uuid, uuid, uuid, text, text) FROM anon;
REVOKE ALL ON FUNCTION public.handle_result_upload(uuid, uuid, uuid, text, text) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.handle_result_upload(uuid, uuid, uuid, text, text) TO service_role;