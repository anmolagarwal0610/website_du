-- ============================================================
-- Phase 2: per-artifact result storage
-- ============================================================

CREATE TABLE IF NOT EXISTS public.result_artifacts (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  result_file_id  UUID NOT NULL,
  case_id         UUID NOT NULL,
  user_id         UUID NOT NULL,
  kind            TEXT NOT NULL,
  path            TEXT NOT NULL,
  size_bytes      BIGINT,
  sha256          TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_result_artifacts_result_file_id
  ON public.result_artifacts(result_file_id);
CREATE INDEX IF NOT EXISTS idx_result_artifacts_case_id
  ON public.result_artifacts(case_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_result_artifacts_unique_path
  ON public.result_artifacts(result_file_id, path);

ALTER TABLE public.result_artifacts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view artifacts for their cases"
  ON public.result_artifacts
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.cases c
      WHERE c.id = result_artifacts.case_id
        AND c.creator_id = auth.uid()
    )
  );

CREATE POLICY "Admins can view all result artifacts"
  ON public.result_artifacts
  FOR SELECT
  USING (has_role(auth.uid(), 'admin'));

-- Inserts/updates/deletes are service-role only (no policy = denied for anon/auth).

-- ============================================================
-- Extend handle_result_upload to optionally bulk-insert artifacts
-- ============================================================
CREATE OR REPLACE FUNCTION public.handle_result_upload(
  p_job_id    uuid,
  p_case_id   uuid,
  p_user_id   uuid,
  p_file_path text,
  p_file_type text DEFAULT 'result_zip',
  p_artifacts jsonb DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, storage
AS $function$
DECLARE
  v_size           bigint;
  v_file_name      text;
  v_result_id      uuid;
  v_existing_url   text;
  v_artifact       jsonb;
BEGIN
  SELECT COALESCE((metadata->>'size')::bigint, 0),
         split_part(name, '/', array_length(string_to_array(name, '/'), 1))
    INTO v_size, v_file_name
    FROM storage.objects
   WHERE bucket_id = 'result-files'
     AND name = p_file_path;

  IF v_file_name IS NULL THEN
    RAISE EXCEPTION 'Storage object not found at result-files/%', p_file_path;
  END IF;

  UPDATE public.result_files
     SET is_current = false
   WHERE case_id = p_case_id
     AND file_type = p_file_type
     AND is_current = true;

  INSERT INTO public.result_files (
    case_id, user_id, job_id, storage_path,
    file_name, file_size_bytes, file_type, is_current, expires_at
  )
  VALUES (
    p_case_id, p_user_id, p_job_id, p_file_path,
    v_file_name, v_size, p_file_type, true, NULL
  )
  RETURNING id INTO v_result_id;

  -- Optionally bulk-insert per-artifact rows
  IF p_artifacts IS NOT NULL AND jsonb_typeof(p_artifacts) = 'array' THEN
    FOR v_artifact IN SELECT * FROM jsonb_array_elements(p_artifacts) LOOP
      INSERT INTO public.result_artifacts (
        result_file_id, case_id, user_id, kind, path, size_bytes, sha256
      )
      VALUES (
        v_result_id,
        p_case_id,
        p_user_id,
        COALESCE(v_artifact->>'kind', 'unknown'),
        v_artifact->>'path',
        NULLIF(v_artifact->>'size', '')::bigint,
        v_artifact->>'sha256'
      )
      ON CONFLICT (result_file_id, path) DO NOTHING;
    END LOOP;
  END IF;

  IF p_job_id IS NOT NULL THEN
    UPDATE public.jobs
       SET status         = 'SUCCEEDED',
           result_file_id = v_result_id,
           updated_at     = now()
     WHERE id = p_job_id;
  END IF;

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

  INSERT INTO public.events (case_id, type, payload)
  VALUES (
    p_case_id,
    'analysis_ready',
    jsonb_build_object(
      'job_id',         p_job_id,
      'result_file_id', v_result_id,
      'storage_path',   p_file_path,
      'file_type',      p_file_type,
      'artifact_count', CASE
                          WHEN p_artifacts IS NULL THEN 0
                          ELSE jsonb_array_length(p_artifacts)
                        END,
      'source',         'handle_result_upload_rpc'
    )
  );

  RETURN v_result_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.handle_result_upload(uuid, uuid, uuid, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.handle_result_upload(uuid, uuid, uuid, text, text, jsonb) TO service_role;
