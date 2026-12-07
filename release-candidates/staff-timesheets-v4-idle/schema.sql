-- Staff timesheets, step 4: idle time (NOT applied; waits for the Owner's separate approval).
-- Adds two tables and seven functions, and replaces five functions from steps 1-2 (policy version, status, shift
-- summary, clock out, start break). Changes no existing table, row, policy or grant, and no recorded clock time.
-- Idle and away periods are kept beside the clock records. Nothing here subtracts them from recorded hours,
-- clocks anyone out, or creates a period for any time before this step is applied.

-- The inactivity threshold. Every change is a new row, so the value in force at any time stays on record.
-- The first row is the default (3 minutes) and marks when idle collection began.
CREATE TABLE public.staff_time_idle_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  threshold_seconds integer NOT NULL CHECK (threshold_seconds BETWEEN 60 AND 3600),
  set_by uuid,
  set_at timestamptz NOT NULL DEFAULT now()
);
-- One row per period with no interaction in the staff area ('idle') or with the staff area in the background
-- ('away', unverified). Page event timestamps are validated against the server clock; legacy reports use server time. A period whose end was never reported keeps ended_at empty
-- and is flagged; an end time is never filled in afterwards.
CREATE TABLE public.staff_shift_idle_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shift_id uuid NOT NULL REFERENCES public.staff_shifts(id),
  staff_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('idle', 'away')),
  started_at timestamptz NOT NULL,
  ended_at timestamptz,
  last_confirmed_at timestamptz NOT NULL,                 -- last time the same open page confirmed the period was still going
  end_reason text CHECK (end_reason IN ('resumed', 'returned', 'break', 'clock_out', 'switched')),
  flagged_at timestamptz,
  flag_reason text CHECK (flag_reason IN ('session_lost', 'no_signal')),
  threshold_seconds integer NOT NULL,                     -- the threshold in force when it began
  client_session uuid NOT NULL,                           -- the open page that reported it; only that page can report its end
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ended_at IS NULL OR ended_at >= started_at),
  CHECK (last_confirmed_at >= started_at),
  CHECK ((ended_at IS NULL) = (end_reason IS NULL)),
  CHECK ((flagged_at IS NULL) = (flag_reason IS NULL)),
  CHECK (ended_at IS NULL OR flagged_at IS NULL)
);
-- At most one period in progress per shift, so idle and away can never run at the same time.
CREATE UNIQUE INDEX staff_shift_idle_one_open ON public.staff_shift_idle_periods (shift_id) WHERE ended_at IS NULL AND flagged_at IS NULL;
CREATE INDEX staff_shift_idle_by_shift ON public.staff_shift_idle_periods (shift_id, started_at);

-- Nobody reads or writes these tables directly; only the functions below can.
REVOKE ALL ON public.staff_time_idle_settings, public.staff_shift_idle_periods FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.staff_time_idle_settings, public.staff_shift_idle_periods TO service_role;
ALTER TABLE public.staff_time_idle_settings ENABLE ROW LEVEL SECURITY;  ALTER TABLE public.staff_time_idle_settings FORCE ROW LEVEL SECURITY;
ALTER TABLE public.staff_shift_idle_periods ENABLE ROW LEVEL SECURITY;  ALTER TABLE public.staff_shift_idle_periods FORCE ROW LEVEL SECURITY;

-- Records are kept: nothing is deleted, a finished or flagged period is final, and periods never overlap each
-- other or a break. This holds for every caller, the functions below included.
CREATE FUNCTION public.staff_time_idle_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN RAISE EXCEPTION 'Timesheet records cannot be removed'; END IF;
  IF TG_TABLE_NAME = 'staff_time_idle_settings' THEN RAISE EXCEPTION 'A recorded setting cannot be changed'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM public.staff_shifts s WHERE s.id = NEW.shift_id AND s.staff_id = NEW.staff_id AND s.clock_in <= NEW.started_at AND s.clock_out IS NULL) THEN RAISE EXCEPTION 'An idle period must lie inside its own shift'; END IF;
    IF NEW.started_at > now() + interval '5 seconds' OR NEW.ended_at IS NOT NULL OR NEW.flagged_at IS NOT NULL THEN RAISE EXCEPTION 'An idle period starts open and never in the future'; END IF;
    IF EXISTS (SELECT 1 FROM public.staff_shift_idle_periods o WHERE o.shift_id = NEW.shift_id AND coalesce(o.ended_at, o.last_confirmed_at) > NEW.started_at) THEN RAISE EXCEPTION 'Idle periods cannot overlap'; END IF;
    IF EXISTS (SELECT 1 FROM public.staff_shift_breaks b WHERE b.shift_id = NEW.shift_id AND coalesce(b.ended_at, 'infinity') > NEW.started_at) THEN RAISE EXCEPTION 'An idle period cannot overlap a break'; END IF;
    RETURN NEW;
  END IF;
  IF OLD.ended_at IS NOT NULL OR OLD.flagged_at IS NOT NULL THEN RAISE EXCEPTION 'A finished idle period cannot be changed'; END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.shift_id IS DISTINCT FROM OLD.shift_id OR NEW.staff_id IS DISTINCT FROM OLD.staff_id OR NEW.kind IS DISTINCT FROM OLD.kind
     OR NEW.started_at IS DISTINCT FROM OLD.started_at OR NEW.threshold_seconds IS DISTINCT FROM OLD.threshold_seconds OR NEW.client_session IS DISTINCT FROM OLD.client_session
     OR NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.last_confirmed_at < OLD.last_confirmed_at THEN RAISE EXCEPTION 'A recorded idle period cannot be rewritten'; END IF;
  IF NEW.ended_at > now() + interval '5 seconds' THEN RAISE EXCEPTION 'An idle period cannot end in the future'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER staff_time_idle_guard_row BEFORE INSERT OR UPDATE OR DELETE ON public.staff_shift_idle_periods FOR EACH ROW EXECUTE FUNCTION public.staff_time_idle_guard();
CREATE TRIGGER staff_time_idle_guard_truncate BEFORE TRUNCATE ON public.staff_shift_idle_periods FOR EACH STATEMENT EXECUTE FUNCTION public.staff_time_idle_guard();
CREATE TRIGGER staff_time_idle_guard_row BEFORE UPDATE OR DELETE ON public.staff_time_idle_settings FOR EACH ROW EXECUTE FUNCTION public.staff_time_idle_guard();
CREATE TRIGGER staff_time_idle_guard_truncate BEFORE TRUNCATE ON public.staff_time_idle_settings FOR EACH STATEMENT EXECUTE FUNCTION public.staff_time_idle_guard();
INSERT INTO public.staff_time_idle_settings (threshold_seconds) VALUES (180);

-- ---- internal helpers (never callable from the browser) ---------------------------------------------
CREATE FUNCTION public.staff_time_idle_threshold() RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT threshold_seconds FROM public.staff_time_idle_settings ORDER BY set_at DESC, id LIMIT 1), 180) $$;
-- How long a period in progress may go without its page confirming it before it counts as lost.
CREATE FUNCTION public.staff_time_idle_stale() RETURNS interval LANGUAGE sql IMMUTABLE SET search_path = public AS $$ SELECT interval '5 minutes' $$;
-- Used when a break starts or the person clocks out: a period its page was still confirming ends now; one that
-- had gone silent is flagged for review with no end time.
CREATE FUNCTION public.staff_time_idle_close(_shift uuid, _reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.staff_shift_idle_periods SET ended_at = greatest(now(), started_at), end_reason = _reason, last_confirmed_at = greatest(last_confirmed_at, now())
   WHERE shift_id = _shift AND ended_at IS NULL AND flagged_at IS NULL AND last_confirmed_at >= now() - public.staff_time_idle_stale();
  UPDATE public.staff_shift_idle_periods SET flagged_at = now(), flag_reason = 'no_signal' WHERE shift_id = _shift AND ended_at IS NULL AND flagged_at IS NULL;
END $$;

-- The notice now describes idle detection, so everyone acknowledges it again before their next clock-in.
CREATE OR REPLACE FUNCTION public.staff_time_policy_version() RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = public AS $$ SELECT 2 $$;

-- ---- reported by the staff area ---------------------------------------------------------------------
-- A period begins. _seconds_ago lets a report that was delayed land on the moment the threshold was reached; it is
-- limited to five minutes and can never reach back before the shift, a break or an earlier period.
-- _event_at preserves the actual browser event moment, including milliseconds; the server checks its reporting window.
-- This is a browser-reported event, not independent proof of inactivity or work.
CREATE FUNCTION public.staff_idle_begin(_kind text, _session uuid, _seconds_ago integer DEFAULT 0, _event_at timestamptz DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); s public.staff_shifts; o public.staff_shift_idle_periods; n public.staff_shift_idle_periods; start_at timestamptz; floor_at timestamptz;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF _kind IS NULL OR _kind NOT IN ('idle', 'away') OR _session IS NULL THEN RAISE EXCEPTION 'Unknown idle report'; END IF;
  IF public.staff_time_role(uid) IS NULL THEN RETURN jsonb_build_object('recorded', false, 'reason', 'not_staff'); END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('staff_time:' || uid::text, 0));
  SELECT * INTO s FROM public.staff_shifts WHERE staff_id = uid AND clock_out IS NULL;
  IF NOT FOUND THEN RETURN jsonb_build_object('recorded', false, 'reason', 'not_clocked_in'); END IF;
  IF EXISTS (SELECT 1 FROM public.staff_shift_breaks WHERE shift_id = s.id AND ended_at IS NULL) THEN RETURN jsonb_build_object('recorded', false, 'reason', 'on_break'); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.staff_time_policy_acks a WHERE a.user_id = uid AND a.policy_version = public.staff_time_policy_version()) THEN RETURN jsonb_build_object('recorded', false, 'reason', 'not_acknowledged'); END IF;
  IF _event_at IS NOT NULL AND (_event_at > now() + interval '5 seconds' OR _event_at < now() - interval '5 minutes') THEN RAISE EXCEPTION 'Idle event timestamp is outside the accepted reporting window'; END IF;
  start_at := coalesce(_event_at, now() - make_interval(secs => least(greatest(coalesce(_seconds_ago, 0), 0), 300)));
  SELECT * INTO o FROM public.staff_shift_idle_periods WHERE shift_id = s.id AND ended_at IS NULL AND flagged_at IS NULL FOR UPDATE;
  IF FOUND THEN
    IF o.client_session = _session AND o.kind = _kind AND o.last_confirmed_at >= now() - public.staff_time_idle_stale() THEN
      UPDATE public.staff_shift_idle_periods SET last_confirmed_at = now() WHERE id = o.id;
      RETURN jsonb_build_object('recorded', true, 'id', o.id, 'kind', o.kind, 'started_at', o.started_at, 'already_open', true);
    ELSIF o.client_session = _session AND o.last_confirmed_at >= now() - public.staff_time_idle_stale() THEN
      start_at := greatest(start_at, o.started_at);
      UPDATE public.staff_shift_idle_periods SET ended_at = start_at, end_reason = 'switched', last_confirmed_at = greatest(last_confirmed_at, start_at) WHERE id = o.id;
    ELSE
      -- Another page began it and never reported its end: it is flagged, not ended.
      UPDATE public.staff_shift_idle_periods SET flagged_at = now(), flag_reason = 'session_lost' WHERE id = o.id;
    END IF;
  END IF;
  SELECT greatest(s.clock_in, (SELECT min(set_at) FROM public.staff_time_idle_settings), (SELECT acknowledged_at FROM public.staff_time_policy_acks WHERE user_id = uid AND policy_version = public.staff_time_policy_version()), (SELECT max(b.ended_at) FROM public.staff_shift_breaks b WHERE b.shift_id = s.id),
                  (SELECT max(coalesce(p.ended_at, p.last_confirmed_at)) FROM public.staff_shift_idle_periods p WHERE p.shift_id = s.id)) INTO floor_at;
  start_at := least(now(), greatest(start_at, floor_at));
  INSERT INTO public.staff_shift_idle_periods(shift_id, staff_id, kind, started_at, last_confirmed_at, threshold_seconds, client_session)
  VALUES (s.id, uid, _kind, start_at, now(), public.staff_time_idle_threshold(), _session) RETURNING * INTO n;
  RETURN jsonb_build_object('recorded', true, 'id', n.id, 'kind', n.kind, 'started_at', n.started_at, 'already_open', false);
END $$;

-- The page that began a period says, about once a minute, that it is still open and the period is still going.
CREATE FUNCTION public.staff_idle_confirm(_session uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); done boolean; sid uuid;
BEGIN
  IF uid IS NULL OR _session IS NULL OR public.staff_time_role(uid) IS NULL THEN RETURN false; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('staff_time:' || uid::text, 0));
  SELECT id INTO sid FROM public.staff_shifts WHERE staff_id = uid AND clock_out IS NULL;
  IF sid IS NULL OR EXISTS (SELECT 1 FROM public.staff_shift_breaks WHERE shift_id = sid AND ended_at IS NULL) THEN RETURN false; END IF;
  UPDATE public.staff_shift_idle_periods SET flagged_at = now(), flag_reason = 'no_signal'
    WHERE shift_id = sid AND ended_at IS NULL AND flagged_at IS NULL AND last_confirmed_at < now() - public.staff_time_idle_stale();
  UPDATE public.staff_shift_idle_periods SET last_confirmed_at = now() WHERE shift_id = sid AND staff_id = uid AND client_session = _session AND ended_at IS NULL AND flagged_at IS NULL;
  done := FOUND;
  RETURN done;
END $$;

-- A period ends when its own page reports interaction or coming back to the foreground. Any other page cannot
-- know when it ended, so its report flags the period instead. _seconds_ago can only make the period shorter.
CREATE FUNCTION public.staff_idle_end(_session uuid, _seconds_ago integer DEFAULT 0, _event_at timestamptz DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); o public.staff_shift_idle_periods; end_at timestamptz;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF _session IS NULL THEN RAISE EXCEPTION 'Unknown idle report'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('staff_time:' || uid::text, 0));
  SELECT p.* INTO o FROM public.staff_shift_idle_periods p WHERE p.staff_id = uid AND p.ended_at IS NULL AND p.flagged_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ended', false, 'flagged', false); END IF;
  IF o.client_session <> _session OR o.last_confirmed_at < now() - public.staff_time_idle_stale() THEN
    UPDATE public.staff_shift_idle_periods SET flagged_at = now(), flag_reason = 'session_lost' WHERE id = o.id;
    RETURN jsonb_build_object('ended', false, 'flagged', true, 'id', o.id);
  END IF;
  IF _event_at IS NOT NULL AND (_event_at < o.started_at OR _event_at > now() + interval '5 seconds') THEN RAISE EXCEPTION 'Idle end timestamp is outside its recorded interval'; END IF;
  end_at := greatest(o.started_at, coalesce(_event_at, now() - make_interval(secs => greatest(coalesce(_seconds_ago, 0), 0))));
  UPDATE public.staff_shift_idle_periods SET ended_at = end_at, end_reason = CASE WHEN o.kind = 'idle' THEN 'resumed' ELSE 'returned' END, last_confirmed_at = greatest(last_confirmed_at, end_at) WHERE id = o.id;
  RETURN jsonb_build_object('ended', true, 'flagged', false, 'id', o.id, 'kind', o.kind, 'started_at', o.started_at, 'ended_at', end_at);
END $$;

-- ---- replaced clock functions: identical to step 1 except that an idle period in progress is closed first ----
-- Neither one is ever called because of inactivity: only the person's own Clock out or Start break does.
CREATE OR REPLACE FUNCTION public.staff_clock_out() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); s public.staff_shifts;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('staff_time:' || uid::text, 0));
  SELECT * INTO s FROM public.staff_shifts WHERE staff_id = uid AND clock_out IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'You are not clocked in'; END IF;
  PERFORM public.staff_time_idle_close(s.id, 'clock_out');
  UPDATE public.staff_shift_breaks SET ended_at = now() WHERE shift_id = s.id AND ended_at IS NULL;
  UPDATE public.staff_shifts SET clock_out = now() WHERE id = s.id RETURNING * INTO s;
  RETURN jsonb_build_object('id', s.id, 'clock_in', s.clock_in, 'clock_out', s.clock_out);
END $$;

CREATE OR REPLACE FUNCTION public.staff_break_start() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := public.staff_time_me(); sid uuid; b public.staff_shift_breaks;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('staff_time:' || uid::text, 0));
  SELECT id INTO sid FROM public.staff_shifts WHERE staff_id = uid AND clock_out IS NULL FOR UPDATE;
  IF sid IS NULL THEN RAISE EXCEPTION 'Clock in before starting a break'; END IF;
  IF EXISTS (SELECT 1 FROM public.staff_shift_breaks WHERE shift_id = sid AND ended_at IS NULL) THEN RAISE EXCEPTION 'You are already on a break'; END IF;
  PERFORM public.staff_time_idle_close(sid, 'break');
  INSERT INTO public.staff_shift_breaks(shift_id, staff_id) VALUES (sid, uid) RETURNING * INTO b;
  RETURN jsonb_build_object('started_at', b.started_at);
END $$;

-- Step 2's shift summary plus the idle and away periods. `idle_monitored` is false for a shift that began before
-- idle collection existed (or was added by a correction), so "no idle recorded" is never shown where nothing was watched.
-- A period in progress that has gone unconfirmed is reported as incomplete even before anything stamps it.
CREATE OR REPLACE FUNCTION public.staff_time_shift_json(s public.staff_shifts) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('id', s.id, 'staff_id', s.staff_id, 'staff_role', s.staff_role,
    'clock_in', coalesce(s.adjusted_clock_in, s.clock_in), 'clock_out', CASE WHEN s.clock_out IS NULL THEN NULL ELSE coalesce(s.adjusted_clock_out, s.clock_out) END,
    'recorded_clock_in', s.clock_in, 'recorded_clock_out', s.clock_out, 'corrected', s.adjusted_by IS NOT NULL, 'from_correction', s.from_correction,
    'breaks', coalesce((SELECT jsonb_agg(jsonb_build_object('started_at', b.started_at, 'ended_at', b.ended_at) ORDER BY b.started_at) FROM public.staff_shift_breaks b WHERE b.shift_id = s.id), '[]'::jsonb),
    'interaction_minutes', (SELECT count(*) FROM public.staff_shift_activity a WHERE a.shift_id = s.id AND a.interacted),
    'no_interaction_minutes', (SELECT count(*) FROM public.staff_shift_activity a WHERE a.shift_id = s.id AND NOT a.interacted),
    'recorded_actions', CASE WHEN s.from_correction THEN 0 ELSE (SELECT count(*) FROM public.admin_action_log l WHERE l.admin_id = s.staff_id AND l.created_at >= s.clock_in AND l.created_at <= coalesce(s.clock_out, now())) END,
    'pending_correction', EXISTS (SELECT 1 FROM public.staff_time_corrections c WHERE c.shift_id = s.id AND c.status = 'pending'),
    'idle_monitored', NOT s.from_correction AND s.clock_in >= (SELECT min(set_at) FROM public.staff_time_idle_settings),
    'idle_periods', coalesce((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'kind', p.kind, 'started_at', p.started_at, 'ended_at', p.ended_at, 'last_confirmed_at', p.last_confirmed_at,
        'status', CASE WHEN p.ended_at IS NOT NULL THEN 'complete' WHEN p.flagged_at IS NOT NULL OR p.last_confirmed_at < now() - public.staff_time_idle_stale() THEN 'incomplete' ELSE 'open' END,
        'end_reason', p.end_reason, 'flag_reason', coalesce(p.flag_reason, CASE WHEN p.ended_at IS NULL AND p.last_confirmed_at < now() - public.staff_time_idle_stale() THEN 'no_signal' END),
        'threshold_seconds', p.threshold_seconds) ORDER BY p.started_at) FROM public.staff_shift_idle_periods p WHERE p.shift_id = s.id), '[]'::jsonb)) $$;

-- Step 2's status plus the threshold now in force, which tells the staff area that idle detection is switched on.
CREATE OR REPLACE FUNCTION public.staff_time_status() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); r text; s public.staff_shifts; b public.staff_shift_breaks;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  r := public.staff_time_role(uid);
  IF r IS NULL THEN RETURN jsonb_build_object('is_staff', false); END IF;
  SELECT * INTO s FROM public.staff_shifts WHERE staff_id = uid AND clock_out IS NULL;
  SELECT * INTO b FROM public.staff_shift_breaks WHERE shift_id = s.id AND ended_at IS NULL;
  RETURN jsonb_build_object('is_staff', true, 'role', r, 'is_owner', r = 'owner', 'policy_version', public.staff_time_policy_version(),
    'acknowledged', EXISTS (SELECT 1 FROM public.staff_time_policy_acks a WHERE a.user_id = uid AND a.policy_version = public.staff_time_policy_version()),
    'shift', CASE WHEN s.id IS NULL THEN NULL ELSE jsonb_build_object('id', s.id, 'clock_in', s.clock_in, 'break_started_at', b.started_at) END, 'now', now(),
    'is_reviewer', public.staff_time_is_reviewer(uid),
    -- Told to the Owner only: whether anyone can currently decide their own corrections.
    'has_reviewer', CASE WHEN r = 'owner' THEN EXISTS (SELECT 1 FROM public.staff_time_reviewers v WHERE v.ended_at IS NULL AND public.staff_time_is_reviewer(v.reviewer_id)) END,
    'idle_threshold_seconds', public.staff_time_idle_threshold());
END $$;

-- ---- Owner only ------------------------------------------------------------------------------------
-- Changes the threshold for periods that begin from now on. Earlier periods keep the threshold they began under.
CREATE FUNCTION public.owner_time_set_idle_threshold(_seconds integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := public.staff_time_owner();
BEGIN
  IF _seconds IS NULL OR _seconds < 60 OR _seconds > 3600 THEN RAISE EXCEPTION 'Choose a threshold between 1 and 60 minutes'; END IF;
  IF _seconds <> public.staff_time_idle_threshold() THEN INSERT INTO public.staff_time_idle_settings(threshold_seconds, set_by) VALUES (_seconds, uid); END IF;
  RETURN jsonb_build_object('threshold_seconds', public.staff_time_idle_threshold());
END $$;

REVOKE ALL ON FUNCTION public.staff_time_idle_guard(), public.staff_time_idle_threshold(), public.staff_time_idle_stale(), public.staff_time_idle_close(uuid, text),
  public.staff_idle_begin(text, uuid, integer, timestamptz), public.staff_idle_confirm(uuid), public.staff_idle_end(uuid, integer, timestamptz), public.owner_time_set_idle_threshold(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.staff_idle_begin(text, uuid, integer, timestamptz), public.staff_idle_confirm(uuid), public.staff_idle_end(uuid, integer, timestamptz), public.owner_time_set_idle_threshold(integer) TO authenticated, service_role;
