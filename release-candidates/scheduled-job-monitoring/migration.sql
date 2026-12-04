-- Scheduled-job run history — REVIEW CANDIDATE (revised Dec 5 2026) — NOT applied to the shared database.
-- One row per authorised scheduled run, written by the server only: opened when the run starts and
-- closed when it finishes. A row that is never closed is a run that was cut off (hosting time limit,
-- crash); two open rows of one job at the same time are overlapping runs; two rows of one job in
-- the same scheduled minute are a repeated call.
-- Additive: no existing table, routine, grant or schedule is changed.
BEGIN;
DO $$ BEGIN
  IF to_regclass('public.scheduled_job_runs') IS NOT NULL THEN RAISE EXCEPTION 'preflight: scheduled_job_runs already exists'; END IF;
END $$;

CREATE TABLE public.scheduled_job_runs (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  job         text        NOT NULL CHECK (job ~ '^[a-z0-9-]{1,64}$'),
  started_at  timestamptz NOT NULL,
  finished_at timestamptz,
  duration_ms integer     CHECK (duration_ms >= 0),
  http_status integer     CHECK (http_status BETWEEN 100 AND 599),
  ok          boolean,
  summary     text        NOT NULL DEFAULT '' CHECK (length(summary) <= 600),
  -- another run of the same job was still open when this one started
  overlapped  boolean     NOT NULL DEFAULT false,
  CONSTRAINT finished_together CHECK ((finished_at IS NULL) = (duration_ms IS NULL) AND (finished_at IS NULL) = (http_status IS NULL) AND (finished_at IS NULL) = (ok IS NULL))
);
CREATE INDEX scheduled_job_runs_job_started_idx ON public.scheduled_job_runs (job, started_at DESC);
CREATE INDEX scheduled_job_runs_open_idx ON public.scheduled_job_runs (job, started_at) WHERE finished_at IS NULL;

ALTER TABLE public.scheduled_job_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.scheduled_job_runs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.scheduled_job_runs TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.scheduled_job_runs TO service_role;

-- Only the owner and admins may read the history; nobody signed in can write it.
CREATE POLICY "Owner and admins read scheduled job runs" ON public.scheduled_job_runs
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'owner'::public.app_role) OR public.has_role(auth.uid(), 'admin'::public.app_role));

-- A run is closed once and never rewritten; an open run is marked "overlapped" by the database itself.
CREATE FUNCTION public.scheduled_job_runs_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.overlapped := EXISTS (SELECT 1 FROM public.scheduled_job_runs r
      WHERE r.job = NEW.job AND r.finished_at IS NULL AND r.started_at > NEW.started_at - interval '15 minutes' AND r.started_at <= NEW.started_at);
    RETURN NEW;
  END IF;
  IF OLD.finished_at IS NOT NULL THEN RAISE EXCEPTION 'a finished run cannot be changed' USING ERRCODE = '42501'; END IF;
  IF NEW.id <> OLD.id OR NEW.job <> OLD.job OR NEW.started_at <> OLD.started_at OR NEW.overlapped <> OLD.overlapped THEN
    RAISE EXCEPTION 'a run keeps its job and start time' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER scheduled_job_runs_guard BEFORE INSERT OR UPDATE ON public.scheduled_job_runs
  FOR EACH ROW EXECUTE FUNCTION public.scheduled_job_runs_guard();

-- Latest state per job (respects the caller's read rule above).
-- "cut_off": started more than 6 minutes ago and never finished (the hosting limit is 5 minutes).
CREATE VIEW public.scheduled_job_last_runs WITH (security_invoker = true) AS
SELECT job,
       max(started_at)                                                      AS last_started_at,
       max(finished_at)                                                     AS last_run_at,
       max(finished_at) FILTER (WHERE ok)                                   AS last_ok_at,
       (array_agg(ok ORDER BY finished_at DESC NULLS LAST, id DESC))[1]     AS last_run_ok,
       (array_agg(duration_ms ORDER BY finished_at DESC NULLS LAST, id DESC))[1] AS last_duration_ms,
       max(duration_ms) FILTER (WHERE started_at > now() - interval '24 hours')  AS max_duration_ms_24h,
       count(*) FILTER (WHERE started_at > now() - interval '24 hours')                                  AS runs_24h,
       count(*) FILTER (WHERE ok IS FALSE AND started_at > now() - interval '24 hours')                  AS failures_24h,
       count(*) FILTER (WHERE duration_ms > 5000 AND started_at > now() - interval '24 hours')           AS over_5s_24h,
       count(*) FILTER (WHERE finished_at IS NULL AND started_at < now() - interval '6 minutes' AND started_at > now() - interval '24 hours') AS cut_off_24h,
       count(*) FILTER (WHERE overlapped AND started_at > now() - interval '24 hours')                   AS overlaps_24h,
       (SELECT count(*) FROM (SELECT 1 FROM public.scheduled_job_runs d WHERE d.job = r.job AND d.started_at > now() - interval '24 hours'
                              GROUP BY date_trunc('minute', d.started_at) HAVING count(*) > 1) x)        AS repeated_minutes_24h
FROM public.scheduled_job_runs r GROUP BY job;
REVOKE ALL ON public.scheduled_job_last_runs FROM PUBLIC, anon;
GRANT SELECT ON public.scheduled_job_last_runs TO authenticated, service_role;

-- Keeps 30 days. Called by the server now and then; no new schedule is created.
CREATE FUNCTION public.purge_scheduled_job_runs() RETURNS integer
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  WITH d AS (DELETE FROM public.scheduled_job_runs WHERE started_at < now() - interval '30 days' RETURNING 1)
  SELECT count(*)::int FROM d;
$$;
REVOKE ALL ON FUNCTION public.purge_scheduled_job_runs() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_scheduled_job_runs() TO service_role;
COMMIT;
