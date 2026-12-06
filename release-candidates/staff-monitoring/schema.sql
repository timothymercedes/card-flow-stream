-- REVIEW CANDIDATE ONLY. Not a migration; never applied automatically and never imported by application code.
-- Creates three NEW tables and four NEW functions. It changes no existing table, policy, function or grant.

-- 1) One row per staff sign-in session. A session row alone is never working time.
CREATE TABLE public.staff_monitoring_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id uuid NOT NULL,                 -- plain id, no cascade: history survives a staff member leaving
  staff_label text NOT NULL CHECK (length(staff_label) BETWEEN 1 AND 100),
  staff_role text NOT NULL CHECK (staff_role IN ('owner','admin','moderator','support')),
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  client_family text CHECK (length(client_family) <= 60),
  UNIQUE (id, staff_id)
);
-- 2) Activity signals. Session end is an appended 'logout' / 'expired' row, never an edit.
CREATE TABLE public.staff_activity_heartbeats (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id uuid NOT NULL,
  staff_id uuid NOT NULL,
  tab_id uuid NOT NULL,
  sequence bigint NOT NULL CHECK (sequence >= 0),
  event_type text NOT NULL CHECK (event_type IN ('login','heartbeat','logout','expired')),
  received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  visible boolean NOT NULL DEFAULT false,
  connected boolean NOT NULL DEFAULT false,
  interaction_age_ms integer CHECK (interaction_age_ms >= 0),
  section text CHECK (length(section) <= 100),
  UNIQUE (session_id, tab_id, sequence),   -- a repeated heartbeat cannot be stored twice
  FOREIGN KEY (session_id, staff_id) REFERENCES public.staff_monitoring_sessions (id, staff_id) ON DELETE RESTRICT
);
-- 3) Administrative actions, written by the server action that performed them. No message text, no keystrokes.
CREATE TABLE public.staff_administrative_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  staff_id uuid NOT NULL,
  staff_label text NOT NULL CHECK (length(staff_label) BETWEEN 1 AND 100),
  staff_role text NOT NULL CHECK (staff_role IN ('owner','admin','moderator','support')),
  session_id uuid REFERENCES public.staff_monitoring_sessions (id) ON DELETE RESTRICT,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  action text NOT NULL CHECK (length(action) BETWEEN 1 AND 100),
  section text CHECK (length(section) <= 100),
  resource_type text CHECK (length(resource_type) <= 60),
  resource_id uuid,
  succeeded boolean NOT NULL,
  safe_summary jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (pg_column_size(safe_summary) <= 4096)
);

-- Access: owner reads only. No browser role may write; the trusted server may only read and append.
REVOKE ALL ON public.staff_monitoring_sessions, public.staff_activity_heartbeats, public.staff_administrative_audit FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.staff_monitoring_sessions, public.staff_activity_heartbeats, public.staff_administrative_audit TO authenticated;
GRANT SELECT, INSERT ON public.staff_monitoring_sessions, public.staff_activity_heartbeats, public.staff_administrative_audit TO service_role;
ALTER TABLE public.staff_monitoring_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_activity_heartbeats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_administrative_audit ENABLE ROW LEVEL SECURITY;
CREATE POLICY owner_reads_staff_sessions ON public.staff_monitoring_sessions FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'owner'::public.app_role));
CREATE POLICY owner_reads_staff_heartbeats ON public.staff_activity_heartbeats FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'owner'::public.app_role));
CREATE POLICY owner_reads_staff_audit ON public.staff_administrative_audit FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'owner'::public.app_role));

-- Append-only: no edit, delete or truncate by anyone, including the trusted server and the table owner.
CREATE FUNCTION public.staff_monitoring_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN RAISE EXCEPTION 'Staff monitoring history is append-only'; END $$;
-- The time of every record is the database clock, whatever the writer supplied.
CREATE FUNCTION public.staff_monitoring_server_time() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN RETURN jsonb_populate_record(NEW, jsonb_build_object(TG_ARGV[0], clock_timestamp())); END $$;
REVOKE EXECUTE ON FUNCTION public.staff_monitoring_immutable(), public.staff_monitoring_server_time() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER staff_sessions_immutable BEFORE UPDATE OR DELETE ON public.staff_monitoring_sessions FOR EACH ROW EXECUTE FUNCTION public.staff_monitoring_immutable();
CREATE TRIGGER staff_heartbeats_immutable BEFORE UPDATE OR DELETE ON public.staff_activity_heartbeats FOR EACH ROW EXECUTE FUNCTION public.staff_monitoring_immutable();
CREATE TRIGGER staff_audit_immutable BEFORE UPDATE OR DELETE ON public.staff_administrative_audit FOR EACH ROW EXECUTE FUNCTION public.staff_monitoring_immutable();
CREATE TRIGGER staff_sessions_no_truncate BEFORE TRUNCATE ON public.staff_monitoring_sessions FOR EACH STATEMENT EXECUTE FUNCTION public.staff_monitoring_immutable();
CREATE TRIGGER staff_heartbeats_no_truncate BEFORE TRUNCATE ON public.staff_activity_heartbeats FOR EACH STATEMENT EXECUTE FUNCTION public.staff_monitoring_immutable();
CREATE TRIGGER staff_audit_no_truncate BEFORE TRUNCATE ON public.staff_administrative_audit FOR EACH STATEMENT EXECUTE FUNCTION public.staff_monitoring_immutable();
CREATE TRIGGER staff_sessions_server_time BEFORE INSERT ON public.staff_monitoring_sessions FOR EACH ROW EXECUTE FUNCTION public.staff_monitoring_server_time('started_at');
CREATE TRIGGER staff_heartbeats_server_time BEFORE INSERT ON public.staff_activity_heartbeats FOR EACH ROW EXECUTE FUNCTION public.staff_monitoring_server_time('received_at');
CREATE TRIGGER staff_audit_server_time BEFORE INSERT ON public.staff_administrative_audit FOR EACH ROW EXECUTE FUNCTION public.staff_monitoring_server_time('occurred_at');

-- Multi-year history lookups.
CREATE INDEX staff_sessions_by_staff ON public.staff_monitoring_sessions (staff_id, started_at DESC);
CREATE INDEX staff_sessions_by_time ON public.staff_monitoring_sessions (started_at DESC);
CREATE INDEX staff_heartbeats_by_staff ON public.staff_activity_heartbeats (staff_id, received_at);
CREATE INDEX staff_heartbeats_by_time ON public.staff_activity_heartbeats (received_at);
CREATE INDEX staff_audit_by_staff ON public.staff_administrative_audit (staff_id, occurred_at DESC);
CREATE INDEX staff_audit_by_time ON public.staff_administrative_audit (occurred_at DESC);
CREATE INDEX staff_audit_by_action ON public.staff_administrative_audit (action, occurred_at DESC);

-- Eastern Time reporting boundaries (daylight-saving aware): day, Monday-to-Sunday week, month, year.
CREATE FUNCTION public.staff_monitoring_et_bounds(_period text, _day date)
RETURNS TABLE (starts_at timestamptz, ends_at timestamptz) LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT d::timestamp AT TIME ZONE 'America/New_York', (d + step)::timestamp AT TIME ZONE 'America/New_York'
  FROM (SELECT CASE _period WHEN 'day' THEN _day WHEN 'week' THEN _day - (extract(isodow FROM _day)::int - 1)
                 WHEN 'month' THEN date_trunc('month', _day)::date WHEN 'year' THEN date_trunc('year', _day)::date END AS d,
               CASE _period WHEN 'day' THEN interval '1 day' WHEN 'week' THEN interval '7 days'
                 WHEN 'month' THEN interval '1 month' WHEN 'year' THEN interval '1 year' END AS step) x
  WHERE d IS NOT NULL $$;

-- Conservative time estimate, same rules as the app's tested calculation: two consecutive signals from the same
-- tab at most 45 seconds apart, both connected, count as observed; they count as active only when both were
-- visible with interaction in the last 5 minutes. Overlapping tabs are merged, never added together.
CREATE FUNCTION public.owner_staff_time_summary(_from timestamptz, _to timestamptz)
RETURNS TABLE (staff_id uuid, staff_label text, sessions_started integer, active_seconds numeric, idle_seconds numeric, observed_seconds numeric)
LANGUAGE plpgsql STABLE SET search_path = '' AS $$
#variable_conflict use_column
BEGIN
  IF NOT coalesce(public.has_role(auth.uid(), 'owner'::public.app_role), false) THEN
    RAISE EXCEPTION 'Owner account required' USING ERRCODE = '42501';
  END IF;
  IF _from IS NULL OR _to IS NULL OR _to <= _from OR _to - _from > interval '400 days' THEN
    RAISE EXCEPTION 'Invalid reporting range' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  WITH p AS (
    SELECT h.staff_id, lag(h.received_at) OVER w AS a, h.received_at AS b,
           h.connected AND lag(h.connected) OVER w AS conn,
           (h.visible AND coalesce(h.interaction_age_ms < 300000, false))
             AND lag(h.visible AND coalesce(h.interaction_age_ms < 300000, false)) OVER w AS act
    FROM public.staff_activity_heartbeats h WHERE h.received_at >= _from AND h.received_at < _to
    WINDOW w AS (PARTITION BY h.session_id, h.tab_id ORDER BY h.sequence)
  ), agg AS (
    SELECT p.staff_id, range_agg(tstzrange(p.a, p.b)) AS obs, range_agg(tstzrange(p.a, p.b)) FILTER (WHERE p.act) AS actv
    FROM p WHERE p.a IS NOT NULL AND p.b > p.a AND p.b - p.a <= interval '45 seconds' AND p.conn GROUP BY p.staff_id
  ), secs AS (
    SELECT agg.staff_id,
      (SELECT coalesce(sum(extract(epoch FROM upper(r) - lower(r))), 0) FROM unnest(agg.obs) r) AS o,
      (SELECT coalesce(sum(extract(epoch FROM upper(r) - lower(r))), 0) FROM unnest(agg.actv) r) AS a
    FROM agg
  ), who AS (
    SELECT s.staff_id, (array_agg(s.staff_label ORDER BY s.started_at DESC))[1] AS staff_label,
           count(*) FILTER (WHERE s.started_at >= _from AND s.started_at < _to)::integer AS n
    FROM public.staff_monitoring_sessions s WHERE s.started_at < _to GROUP BY s.staff_id
  )
  SELECT who.staff_id, who.staff_label, who.n, coalesce(secs.a, 0), coalesce(secs.o, 0) - coalesce(secs.a, 0), coalesce(secs.o, 0)
  FROM who LEFT JOIN secs ON secs.staff_id = who.staff_id
  WHERE who.n > 0 OR secs.staff_id IS NOT NULL ORDER BY who.staff_label, who.staff_id;
END $$;
REVOKE EXECUTE ON FUNCTION public.owner_staff_time_summary(timestamptz, timestamptz), public.staff_monitoring_et_bounds(text, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_staff_time_summary(timestamptz, timestamptz), public.staff_monitoring_et_bounds(text, date) TO authenticated, service_role;
