-- Rollback of the scheduled-job run history candidate. Removes only what migration.sql created.
-- The history rows are diagnostic only; nothing else reads them.
BEGIN;
DROP FUNCTION IF EXISTS public.purge_scheduled_job_runs();
DROP VIEW IF EXISTS public.scheduled_job_last_runs;
DROP TABLE IF EXISTS public.scheduled_job_runs;
DROP FUNCTION IF EXISTS public.scheduled_job_runs_guard();
COMMIT;
