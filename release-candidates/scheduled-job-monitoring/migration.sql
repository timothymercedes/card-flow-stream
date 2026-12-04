-- Scheduled-job run history — REVIEW CANDIDATE (Dec 4 2026) — NOT applied to the shared database.
-- One row per finished, authorised scheduled run, written by the server only.
-- Additive: no existing table, routine, grant or schedule is changed.
BEGIN;
DO $$ BEGIN
  IF to_regclass('public.scheduled_job_runs') IS NOT NULL THEN RAISE EXCEPTION 'preflight: scheduled_job_runs already exists'; END IF;
END $$;

CREATE TABLE public.scheduled_job_runs (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  job         text        NOT NULL CHECK (job ~ '^[a-z0-9-]{1,64}$'),
  started_at  timestamptz NOT NULL,
  finished_at timestamptz NOT NULL DEFAULT now(),
  duration_ms integer     NOT NULL CHECK (duration_ms >= 0),
  http_status integer     NOT NULL CHECK (http_status BETWEEN 100 AND 599),
  ok          boolean     NOT NULL,
  summary     text        NOT NULL DEFAULT '' CHECK (length(summary) <= 600)
);
CREATE INDEX scheduled_job_runs_job_finished_idx ON public.scheduled_job_runs (job, finished_at DESC);

ALTER TABLE public.scheduled_job_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.scheduled_job_runs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.scheduled_job_runs TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.scheduled_job_runs TO service_role;

-- Only the owner and admins may read the history; nobody signed in can write it.
CREATE POLICY "Owner and admins read scheduled job runs" ON public.scheduled_job_runs
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'owner'::public.app_role) OR public.has_role(auth.uid(), 'admin'::public.app_role));

-- Latest state per job (respects the caller's read rule above).
CREATE VIEW public.scheduled_job_last_runs WITH (security_invoker = true) AS
SELECT job,
       max(finished_at)                                   AS last_run_at,
       max(finished_at) FILTER (WHERE ok)                 AS last_ok_at,
       (array_agg(ok ORDER BY finished_at DESC, id DESC))[1]     AS last_run_ok,
       (array_agg(duration_ms ORDER BY finished_at DESC, id DESC))[1] AS last_duration_ms,
       count(*) FILTER (WHERE finished_at > now() - interval '24 hours')            AS runs_24h,
       count(*) FILTER (WHERE NOT ok AND finished_at > now() - interval '24 hours') AS failures_24h,
       count(*) FILTER (WHERE duration_ms > 5000 AND finished_at > now() - interval '24 hours') AS over_5s_24h
FROM public.scheduled_job_runs GROUP BY job;
REVOKE ALL ON public.scheduled_job_last_runs FROM PUBLIC, anon;
GRANT SELECT ON public.scheduled_job_last_runs TO authenticated, service_role;

-- Keeps 30 days. Called by the server now and then; no new schedule is created.
CREATE FUNCTION public.purge_scheduled_job_runs() RETURNS integer
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  WITH d AS (DELETE FROM public.scheduled_job_runs WHERE finished_at < now() - interval '30 days' RETURNING 1)
  SELECT count(*)::int FROM d;
$$;
REVOKE ALL ON FUNCTION public.purge_scheduled_job_runs() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_scheduled_job_runs() TO service_role;
COMMIT;
