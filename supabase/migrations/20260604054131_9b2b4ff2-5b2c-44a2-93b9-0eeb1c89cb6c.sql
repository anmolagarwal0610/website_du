
ALTER TABLE public.cases ADD COLUMN IF NOT EXISTS pre_archive_updated_at timestamptz;

CREATE OR REPLACE FUNCTION public.restore_case_status(p_case_id uuid)
RETURNS public.cases
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.cases;
  v_target text;
  v_snapshot_ts timestamptz;
BEGIN
  SELECT * INTO v_row FROM public.cases WHERE id = p_case_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Case not found: %', p_case_id;
  END IF;

  -- Permission: creator or admin
  IF NOT (v_row.creator_id = auth.uid() OR public.has_role(auth.uid(), 'admin')) THEN
    RAISE EXCEPTION 'Not authorized to restore this case';
  END IF;

  IF v_row.pre_archive_status IS NOT NULL
     AND v_row.pre_archive_status IN ('Draft','Processing','Ready','Failed','Timeout','Review') THEN
    v_target := v_row.pre_archive_status;
  ELSIF v_row.result_zip_url IS NOT NULL THEN
    v_target := 'Ready';
  ELSIF v_row.hitl_stage IS NOT NULL OR v_row.csv_zip_url IS NOT NULL THEN
    v_target := 'Review';
  ELSE
    v_target := 'Draft';
  END IF;

  v_snapshot_ts := v_row.pre_archive_updated_at;

  -- Bypass the updated_at trigger so we can restore the original timestamp.
  PERFORM set_config('session_replication_role', 'replica', true);

  UPDATE public.cases
     SET status = v_target::case_status,
         pre_archive_status = NULL,
         pre_archive_updated_at = NULL,
         updated_at = COALESCE(v_snapshot_ts, updated_at)
   WHERE id = p_case_id
   RETURNING * INTO v_row;

  PERFORM set_config('session_replication_role', 'origin', true);

  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.restore_case_status(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.restore_case_status(uuid) TO service_role;
