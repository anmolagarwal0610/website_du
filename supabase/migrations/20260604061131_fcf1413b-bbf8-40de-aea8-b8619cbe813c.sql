DROP FUNCTION IF EXISTS public.restore_case_status(uuid);
ALTER TABLE public.cases DROP COLUMN IF EXISTS pre_archive_updated_at;