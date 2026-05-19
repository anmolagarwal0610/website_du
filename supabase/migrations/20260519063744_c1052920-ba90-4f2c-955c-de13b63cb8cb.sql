
DO $$
DECLARE
  job_id bigint;
BEGIN
  SELECT jobid INTO job_id FROM cron.job WHERE jobname = 'nightly-storage-cleanup';
  IF job_id IS NOT NULL THEN
    PERFORM cron.unschedule(job_id);
  END IF;
END $$;

SELECT cron.schedule(
  'nightly-storage-cleanup',
  '0 0 * * *',
  $$
  SELECT net.http_post(
    url:='https://db.finnavigatorai.com/functions/v1/cleanup-storage',
    headers:='{"Content-Type": "application/json", "Authorization": "Bearer 9a94ff3e2519f73f8cddb84b758c3661637b8f833e05303aba7c23c745ccbdf5"}'::jsonb,
    body:='{}'::jsonb
  ) AS request_id;
  $$
);
