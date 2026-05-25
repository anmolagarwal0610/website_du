CREATE OR REPLACE FUNCTION public.delete_case_storage_files()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'storage'
AS $function$
BEGIN
  -- Allow direct storage deletions within this trigger
  PERFORM set_config('storage.allow_delete_query', 'true', true);

  -- Delete files from case-files bucket
  DELETE FROM storage.objects
  WHERE bucket_id = 'case-files'
    AND (
      name LIKE '%/' || OLD.id::text || '/%'
      OR name LIKE '%case_' || OLD.id::text || '_%'
    );

  -- Delete files from result-files bucket (covers per-artifact run_* trees too)
  DELETE FROM storage.objects
  WHERE bucket_id = 'result-files'
    AND name LIKE '%/' || OLD.id::text || '/%';

  -- Delete result_artifacts rows for this case
  DELETE FROM public.result_artifacts
  WHERE case_id = OLD.id;

  -- CRITICAL: clear jobs.result_file_id pointing at this case's result_files
  -- BEFORE deleting result_files, otherwise jobs_result_file_id_fkey blocks
  -- the delete with 23503 (foreign_key_violation).
  UPDATE public.jobs
     SET result_file_id = NULL
   WHERE result_file_id IN (
     SELECT id FROM public.result_files WHERE case_id = OLD.id
   );

  -- Also null out any job row that points to this session/case directly,
  -- in case a future FK is added on session_id.
  UPDATE public.jobs
     SET result_file_id = NULL
   WHERE session_id = OLD.id::text
     AND result_file_id IS NOT NULL;

  -- Now safe to delete result_files
  DELETE FROM public.result_files
  WHERE case_id = OLD.id;

  -- Delete shared fund trail storage files
  DELETE FROM storage.objects
  WHERE bucket_id = 'shared-fund-trails'
    AND name IN (
      SELECT storage_path
      FROM public.shared_fund_trails
      WHERE case_id = OLD.id
    );

  -- Delete shared_fund_trails table records
  DELETE FROM public.shared_fund_trails
  WHERE case_id = OLD.id;

  -- Delete fund_trail_views records
  DELETE FROM public.fund_trail_views
  WHERE case_id = OLD.id;

  RETURN OLD;
END;
$function$;