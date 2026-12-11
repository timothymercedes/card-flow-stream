-- Staff timesheets, step 5: activity status and inactivity records (NOT applied; applies after step 4 and waits
-- for the Owner's separate approval).
-- Adds three tables and nine functions, widens two value lists on the step 4 idle table, and replaces five step 2-4
-- functions (policy version, idle threshold, status, shift summary, Owner threshold setter).
-- Nothing here subtracts inactivity from recorded hours, clocks anyone out, changes a recorded clock time, or
-- creates a record for any time before it is applied.

-- Idle, away and reminder times. Every change is a new row, so the values in force at any time stay on record.
CREATE TABLE public.staff_time_activity_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idle_seconds integer NOT NULL CHECK (idle_seconds BETWEEN 60 AND 3600),
  away_seconds integer NOT NULL,
  reminder_seconds integer NOT NULL,
  set_by uuid,
  set_at timestamptz NOT NULL DEFAULT now(),
  CHECK (away_seconds > idle_seconds AND away_seconds <= 7200),
  CHECK (reminder_seconds >= away_seconds AND reminder_seconds <= 14400)
);
INSERT INTO public.staff_time_activity_settings (idle_seconds, away_seconds, reminder_seconds) VALUES (300, 900, 1800);

-- The last moment the server itself heard from a staff member's open management area, on any tab or device.
-- One row per person, so several tabs or devices can never be counted as several people or several sessions.
CREATE TABLE public.staff_time_presence (
  staff_id uuid PRIMARY KEY,
  session uuid,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  last_interaction_at timestamptz,
  interaction_session uuid,
  reminded_for timestamptz
);

-- A staff member's own explanation of one inactivity record ("I was reading evidence"), and the Owner's answer.
-- The record itself is never changed or removed by an explanation.
CREATE TABLE public.staff_idle_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  period_id uuid NOT NULL UNIQUE REFERENCES public.staff_shift_idle_periods(id),
  staff_id uuid NOT NULL,
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 10 AND 1000),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'noted')),
  decided_by uuid,
  decided_at timestamptz,
  decision_note text CHECK (decision_note IS NULL OR char_length(decision_note) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status IN ('accepted', 'declined')) = (decided_by IS NOT NULL AND decided_at IS NOT NULL))
);
CREATE INDEX staff_idle_reviews_by_status ON public.staff_idle_reviews (status, created_at);

REVOKE ALL ON public.staff_time_activity_settings, public.staff_time_presence, public.staff_idle_reviews FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.staff_time_activity_settings, public.staff_time_presence, public.staff_idle_reviews TO service_role;
ALTER TABLE public.staff_time_activity_settings ENABLE ROW LEVEL SECURITY;  ALTER TABLE public.staff_time_activity_settings FORCE ROW LEVEL SECURITY;
ALTER TABLE public.staff_time_presence ENABLE ROW LEVEL SECURITY;           ALTER TABLE public.staff_time_presence FORCE ROW LEVEL SECURITY;
ALTER TABLE public.staff_idle_reviews ENABLE ROW LEVEL SECURITY;            ALTER TABLE public.staff_idle_reviews FORCE ROW LEVEL SECURITY;

-- Settings history and explanations are kept: no deletion, no rewriting of a setting, and an explanation's own
-- words and a recorded decision never change.
CREATE FUNCTION public.staff_time_activity_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN RAISE EXCEPTION 'Timesheet records cannot be removed'; END IF;
  IF TG_TABLE_NAME = 'staff_time_activity_settings' THEN RAISE EXCEPTION 'A recorded setting cannot be changed'; END IF;
  IF OLD.status <> 'pending' OR NEW.id IS DISTINCT FROM OLD.id OR NEW.period_id IS DISTINCT FROM OLD.period_id OR NEW.staff_id IS DISTINCT FROM OLD.staff_id
     OR NEW.reason IS DISTINCT FROM OLD.reason OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN RAISE EXCEPTION 'A recorded explanation cannot be rewritten'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER staff_time_activity_guard_row BEFORE UPDATE OR DELETE ON public.staff_time_activity_settings FOR EACH ROW EXECUTE FUNCTION public.staff_time_activity_guard();
CREATE TRIGGER staff_time_activity_guard_truncate BEFORE TRUNCATE ON public.staff_time_activity_settings FOR EACH STATEMENT EXECUTE FUNCTION public.staff_time_activity_guard();
CREATE TRIGGER staff_time_activity_guard_row BEFORE UPDATE OR DELETE ON public.staff_idle_reviews FOR EACH ROW EXECUTE FUNCTION public.staff_time_activity_guard();
CREATE TRIGGER staff_time_activity_guard_truncate BEFORE TRUNCATE ON public.staff_idle_reviews FOR EACH STATEMENT EXECUTE FUNCTION public.staff_time_activity_guard();

-- A third kind of record: the server heard nothing at all (connection lost, device asleep, browser closed).
-- It is kept apart from idle and away, which mean "connected, but no interaction".
ALTER TABLE public.staff_shift_idle_periods DROP CONSTRAINT staff_shift_idle_periods_kind_check;
ALTER TABLE public.staff_shift_idle_periods ADD CONSTRAINT staff_shift_idle_periods_kind_check CHECK (kind IN ('idle', 'away', 'disconnected'));
ALTER TABLE public.staff_shift_idle_periods DROP CONSTRAINT staff_shift_idle_periods_end_reason_check;
ALTER TABLE public.staff_shift_idle_periods ADD CONSTRAINT staff_shift_idle_periods_end_reason_check CHECK (end_reason IN ('resumed', 'returned', 'break', 'clock_out', 'switched', 'disconnected', 'reconnected'));

-- ---- internal helpers (never callable from the browser) ---------------------------------------------
CREATE FUNCTION public.staff_time_activity_config() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT jsonb_build_object('idle_seconds', idle_seconds, 'away_seconds', away_seconds, 'reminder_seconds', reminder_seconds) FROM public.staff_time_activity_settings ORDER BY set_at DESC, id LIMIT 1),
                  jsonb_build_object('idle_seconds', 300, 'away_seconds', 900, 'reminder_seconds', 1800)) $$;
-- The idle threshold now comes from the activity settings.
CREATE OR REPLACE FUNCTION public.staff_time_idle_threshold() RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT (public.staff_time_activity_config()->>'idle_seconds')::integer $$;
-- How long the server may hear nothing before a clocked-in person counts as offline.
CREATE FUNCTION public.staff_time_offline_after() RETURNS interval LANGUAGE sql IMMUTABLE SET search_path = public AS $$ SELECT interval '150 seconds' $$;
-- The last moment the server heard anything from the person during a shift: an activity report, or a page starting,
-- confirming or ending an inactivity record.
CREATE FUNCTION public.staff_time_last_heard(_uid uuid, _shift uuid) RETURNS timestamptz LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT greatest((SELECT last_seen_at FROM public.staff_time_presence WHERE staff_id = _uid),
                  (SELECT max(coalesce(q.ended_at, q.last_confirmed_at)) FROM public.staff_shift_idle_periods q WHERE q.shift_id = _shift)) $$;
-- One person's status right now. Exactly one of: clocked_out, on_break, offline, away, idle, active.
CREATE FUNCTION public.staff_time_live(_uid uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.staff_shifts; b public.staff_shift_breaks; p public.staff_time_presence; o public.staff_shift_idle_periods; heard timestamptz;
BEGIN
  SELECT * INTO p FROM public.staff_time_presence WHERE staff_id = _uid;
  SELECT * INTO s FROM public.staff_shifts WHERE staff_id = _uid AND clock_out IS NULL;
  IF s.id IS NULL THEN RETURN jsonb_build_object('status', 'clocked_out', 'since', (SELECT max(clock_out) FROM public.staff_shifts WHERE staff_id = _uid), 'last_activity', p.last_interaction_at); END IF;
  SELECT * INTO b FROM public.staff_shift_breaks WHERE shift_id = s.id AND ended_at IS NULL;
  IF b.id IS NOT NULL THEN RETURN jsonb_build_object('status', 'on_break', 'since', b.started_at, 'last_activity', p.last_interaction_at, 'clock_in', s.clock_in); END IF;
  heard := public.staff_time_last_heard(_uid, s.id);
  IF p.staff_id IS NULL OR heard < now() - public.staff_time_offline_after() THEN
    RETURN jsonb_build_object('status', 'offline', 'since', coalesce(heard, s.clock_in), 'last_activity', p.last_interaction_at, 'clock_in', s.clock_in); END IF;
  SELECT * INTO o FROM public.staff_shift_idle_periods WHERE shift_id = s.id AND ended_at IS NULL AND flagged_at IS NULL AND kind IN ('idle', 'away') AND last_confirmed_at >= now() - public.staff_time_idle_stale();
  IF o.id IS NOT NULL THEN RETURN jsonb_build_object('status', o.kind, 'since', o.started_at, 'last_activity', p.last_interaction_at, 'clock_in', s.clock_in); END IF;
  RETURN jsonb_build_object('status', 'active', 'since', coalesce(p.last_interaction_at, s.clock_in), 'last_activity', p.last_interaction_at, 'clock_in', s.clock_in);
END $$;

-- The notice now describes statuses, disconnection records and reminders, so everyone acknowledges it again.
CREATE OR REPLACE FUNCTION public.staff_time_policy_version() RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = public AS $$ SELECT 3 $$;

-- ---- reported by the management area ---------------------------------------------------------------
-- Sent about once a minute by every open management tab: "I am connected", and whether anything was clicked,
-- tapped or typed in the management area since the last report. From this the server alone works out:
--  * disconnection: if it heard nothing from the person for longer than the offline limit, the silence is recorded
--    as one 'disconnected' record from the last moment it did hear from them until now. An idle or away record
--    that was open when the silence began ends at the last moment its page confirmed it;
--  * activity elsewhere: interaction on another tab or device ends an inactivity record now;
--  * the reminder: one notice once inactivity reaches the reminder time, at most once per stretch.
CREATE FUNCTION public.staff_presence_beat(_session uuid, _interacted boolean DEFAULT false, _visible boolean DEFAULT true) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); s public.staff_shifts; p public.staff_time_presence; o public.staff_shift_idle_periods; n public.staff_shift_idle_periods;
  cfg jsonb; floor_at timestamptz; acked timestamptz; remind boolean := false; did boolean := coalesce(_interacted, false); quiet_from timestamptz;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF _session IS NULL THEN RAISE EXCEPTION 'Unknown activity report'; END IF;
  IF public.staff_time_role(uid) IS NULL THEN RETURN jsonb_build_object('recorded', false, 'reason', 'not_staff'); END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('staff_time:' || uid::text, 0));
  SELECT * INTO s FROM public.staff_shifts WHERE staff_id = uid AND clock_out IS NULL;
  SELECT acknowledged_at INTO acked FROM public.staff_time_policy_acks WHERE user_id = uid AND policy_version = public.staff_time_policy_version();
  IF s.id IS NULL OR acked IS NULL OR EXISTS (SELECT 1 FROM public.staff_shift_breaks WHERE shift_id = s.id AND ended_at IS NULL) THEN
    -- Not being timed right now: nothing is kept except, while on a break, that the page is connected.
    IF s.id IS NOT NULL AND acked IS NOT NULL THEN
      INSERT INTO public.staff_time_presence(staff_id, session, last_seen_at) VALUES (uid, _session, now()) ON CONFLICT (staff_id) DO UPDATE SET session = EXCLUDED.session, last_seen_at = now();
    END IF;
    RETURN jsonb_build_object('recorded', false, 'reason', CASE WHEN s.id IS NULL THEN 'not_clocked_in' WHEN acked IS NULL THEN 'not_acknowledged' ELSE 'on_break' END, 'live', public.staff_time_live(uid));
  END IF;
  cfg := public.staff_time_activity_config();
  SELECT * INTO p FROM public.staff_time_presence WHERE staff_id = uid FOR UPDATE;
  SELECT * INTO o FROM public.staff_shift_idle_periods WHERE shift_id = s.id AND ended_at IS NULL AND flagged_at IS NULL FOR UPDATE;
  IF p.staff_id IS NOT NULL AND public.staff_time_last_heard(uid, s.id) < now() - public.staff_time_offline_after() THEN
    IF o.id IS NOT NULL THEN
      UPDATE public.staff_shift_idle_periods SET ended_at = greatest(started_at, last_confirmed_at), end_reason = 'disconnected' WHERE id = o.id;
      o := NULL;
    END IF;
    SELECT greatest(s.clock_in, acked, p.last_seen_at, (SELECT min(set_at) FROM public.staff_time_activity_settings), (SELECT max(b.ended_at) FROM public.staff_shift_breaks b WHERE b.shift_id = s.id),
                    (SELECT max(coalesce(q.ended_at, q.last_confirmed_at)) FROM public.staff_shift_idle_periods q WHERE q.shift_id = s.id)) INTO floor_at;
    IF floor_at < now() - public.staff_time_offline_after() THEN
      INSERT INTO public.staff_shift_idle_periods(shift_id, staff_id, kind, started_at, last_confirmed_at, threshold_seconds, client_session)
      VALUES (s.id, uid, 'disconnected', floor_at, now(), extract(epoch FROM public.staff_time_offline_after())::integer, _session) RETURNING * INTO n;
      UPDATE public.staff_shift_idle_periods SET ended_at = now(), end_reason = 'reconnected' WHERE id = n.id;
    END IF;
    -- Coming back took an interaction with the device, whatever this report says.
    did := true;
  END IF;
  IF did AND o.id IS NOT NULL AND o.client_session <> _session THEN
    IF o.last_confirmed_at >= now() - public.staff_time_idle_stale() THEN
      UPDATE public.staff_shift_idle_periods SET ended_at = greatest(started_at, now()), end_reason = 'resumed', last_confirmed_at = greatest(last_confirmed_at, now()) WHERE id = o.id;
    ELSE
      UPDATE public.staff_shift_idle_periods SET flagged_at = now(), flag_reason = 'session_lost' WHERE id = o.id;
    END IF;
  END IF;
  INSERT INTO public.staff_time_presence(staff_id, session, last_seen_at, last_interaction_at, interaction_session)
  VALUES (uid, _session, now(), now(), _session)
  ON CONFLICT (staff_id) DO UPDATE SET session = EXCLUDED.session, last_seen_at = now(),
    last_interaction_at = CASE WHEN did THEN now() ELSE public.staff_time_presence.last_interaction_at END,
    interaction_session = CASE WHEN did THEN EXCLUDED.session ELSE public.staff_time_presence.interaction_session END,
    reminded_for = CASE WHEN did THEN NULL ELSE public.staff_time_presence.reminded_for END
  RETURNING * INTO p;
  IF coalesce(_visible, true) THEN PERFORM public.staff_activity_ping(did); END IF;
  -- The reminder counts from the last interaction, or from the end of a break or the clock-in if that came later.
  quiet_from := greatest(p.last_interaction_at, s.clock_in, (SELECT max(b.ended_at) FROM public.staff_shift_breaks b WHERE b.shift_id = s.id));
  IF NOT did AND quiet_from <= now() - make_interval(secs => (cfg->>'reminder_seconds')::integer) AND p.reminded_for IS DISTINCT FROM p.last_interaction_at THEN
    UPDATE public.staff_time_presence SET reminded_for = last_interaction_at WHERE staff_id = uid;
    remind := true;
    BEGIN
      PERFORM public.notify_user(_user_id => uid, _type => 'system', _category => 'system',
        _body => 'You are clocked in and there has been no activity in the management area for a while. If you have finished, remember to clock out or start a break.', _link => '/admin/timesheet');
    EXCEPTION WHEN OTHERS THEN NULL; -- a notice that cannot be sent never blocks the activity report
    END;
  END IF;
  RETURN jsonb_build_object('recorded', true, 'remind', remind, 'live', public.staff_time_live(uid));
END $$;

-- An idle or away record begins, exactly as in step 4, unless the person interacted on another tab or device
-- within the idle time: then they are active, and nothing is recorded.
CREATE FUNCTION public.staff_inactivity_begin(_kind text, _session uuid, _seconds_ago integer DEFAULT 0, _event_at timestamptz DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); p public.staff_time_presence;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF _kind IS NULL OR _kind NOT IN ('idle', 'away') THEN RAISE EXCEPTION 'Unknown idle report'; END IF;
  SELECT * INTO p FROM public.staff_time_presence WHERE staff_id = uid;
  IF p.staff_id IS NOT NULL AND p.interaction_session IS DISTINCT FROM _session AND p.last_interaction_at > now() - make_interval(secs => public.staff_time_idle_threshold()) THEN
    RETURN jsonb_build_object('recorded', false, 'reason', 'active_elsewhere');
  END IF;
  RETURN public.staff_idle_begin(_kind, _session, _seconds_ago, _event_at);
END $$;

-- ---- explanations ----------------------------------------------------------------------------------
-- A staff member explains one of their own finished inactivity records. The Owner's own explanation is kept as a
-- note, because nobody decides their own.
CREATE FUNCTION public.staff_idle_request_review(_period uuid, _reason text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := public.staff_time_me(); q public.staff_shift_idle_periods; r public.staff_idle_reviews;
BEGIN
  IF _reason IS NULL OR char_length(btrim(_reason)) < 10 THEN RAISE EXCEPTION 'Explain what you were doing (at least 10 characters)'; END IF;
  SELECT * INTO q FROM public.staff_shift_idle_periods WHERE id = _period AND staff_id = uid;
  IF NOT FOUND THEN RAISE EXCEPTION 'That record was not found on your timesheet'; END IF;
  IF q.ended_at IS NULL AND q.flagged_at IS NULL THEN RAISE EXCEPTION 'That record is still in progress'; END IF;
  IF EXISTS (SELECT 1 FROM public.staff_idle_reviews WHERE period_id = _period) THEN RAISE EXCEPTION 'You have already explained this record'; END IF;
  INSERT INTO public.staff_idle_reviews(period_id, staff_id, reason, status) VALUES (_period, uid, left(btrim(_reason), 1000), CASE WHEN public.staff_time_role(uid) = 'owner' THEN 'noted' ELSE 'pending' END) RETURNING * INTO r;
  RETURN jsonb_build_object('id', r.id, 'status', r.status);
END $$;

CREATE FUNCTION public.owner_idle_review_decide(_review uuid, _accept boolean, _note text DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := public.staff_time_owner(); r public.staff_idle_reviews;
BEGIN
  IF _accept IS NULL THEN RAISE EXCEPTION 'Choose accept or decline'; END IF;
  SELECT * INTO r FROM public.staff_idle_reviews WHERE id = _review FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'That explanation was not found'; END IF;
  IF r.status <> 'pending' THEN RAISE EXCEPTION 'That explanation has already been answered'; END IF;
  IF r.staff_id = uid THEN RAISE EXCEPTION 'You cannot decide your own explanation'; END IF;
  UPDATE public.staff_idle_reviews SET status = CASE WHEN _accept THEN 'accepted' ELSE 'declined' END, decided_by = uid, decided_at = now(), decision_note = nullif(left(btrim(coalesce(_note, '')), 1000), '') WHERE id = r.id RETURNING * INTO r;
  BEGIN
    PERFORM public.notify_user(_user_id => r.staff_id, _type => 'system', _category => 'system',
      _body => CASE WHEN _accept THEN 'Your explanation of an inactivity record was accepted.' ELSE 'Your explanation of an inactivity record was reviewed. Open your timesheet to read the answer.' END, _link => '/admin/timesheet');
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
  RETURN jsonb_build_object('ok', true, 'status', r.status);
END $$;

CREATE FUNCTION public.owner_idle_reviews(_status text DEFAULT 'pending') RETURNS SETOF jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.staff_time_owner();
  RETURN QUERY SELECT jsonb_build_object('id', r.id, 'period_id', r.period_id, 'staff_id', r.staff_id, 'reason', r.reason, 'status', r.status, 'decided_at', r.decided_at, 'decision_note', r.decision_note, 'created_at', r.created_at,
      'kind', q.kind, 'started_at', q.started_at, 'ended_at', q.ended_at)
    FROM public.staff_idle_reviews r JOIN public.staff_shift_idle_periods q ON q.id = r.period_id
    WHERE _status IS NULL OR r.status = _status ORDER BY r.created_at DESC LIMIT 500;
END $$;

-- ---- replaced read functions ------------------------------------------------------------------------
-- Step 4's shift summary; each inactivity record now also carries the staff member's explanation, if any.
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
        'threshold_seconds', p.threshold_seconds,
        'review', (SELECT jsonb_build_object('id', r.id, 'reason', r.reason, 'status', r.status, 'decision_note', r.decision_note, 'decided_at', r.decided_at, 'created_at', r.created_at) FROM public.staff_idle_reviews r WHERE r.period_id = p.id)) ORDER BY p.started_at)
      FROM public.staff_shift_idle_periods p WHERE p.shift_id = s.id), '[]'::jsonb)) $$;

-- Step 4's status plus the activity settings and the caller's own status right now.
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
    'has_reviewer', CASE WHEN r = 'owner' THEN EXISTS (SELECT 1 FROM public.staff_time_reviewers v WHERE v.ended_at IS NULL AND public.staff_time_is_reviewer(v.reviewer_id)) END,
    'idle_threshold_seconds', public.staff_time_idle_threshold(), 'activity_settings', public.staff_time_activity_config(), 'live', public.staff_time_live(uid));
END $$;

-- ---- Owner only ------------------------------------------------------------------------------------
-- Every staff member's status right now.
CREATE FUNCTION public.owner_time_live_status() RETURNS SETOF jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.staff_time_owner();
  RETURN QUERY SELECT jsonb_build_object('staff_id', u.user_id) || public.staff_time_live(u.user_id)
    FROM (SELECT DISTINCT user_id FROM public.user_roles WHERE role::text IN ('owner', 'admin', 'moderator', 'support')) u;
END $$;

-- Changes the idle, away and reminder times for records that begin from now on.
CREATE FUNCTION public.owner_time_set_activity_settings(_idle integer, _away integer, _reminder integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := public.staff_time_owner(); cur jsonb := public.staff_time_activity_config();
BEGIN
  IF _idle IS NULL OR _idle < 60 OR _idle > 3600 THEN RAISE EXCEPTION 'Choose an idle time between 1 and 60 minutes'; END IF;
  IF _away IS NULL OR _away <= _idle OR _away > 7200 THEN RAISE EXCEPTION 'The away time must be longer than the idle time and at most 2 hours'; END IF;
  IF _reminder IS NULL OR _reminder < _away OR _reminder > 14400 THEN RAISE EXCEPTION 'The reminder must come at or after the away time and within 4 hours'; END IF;
  IF (cur->>'idle_seconds')::integer <> _idle OR (cur->>'away_seconds')::integer <> _away OR (cur->>'reminder_seconds')::integer <> _reminder THEN
    INSERT INTO public.staff_time_activity_settings(idle_seconds, away_seconds, reminder_seconds, set_by) VALUES (_idle, _away, _reminder, uid);
  END IF;
  RETURN public.staff_time_activity_config();
END $$;
-- Step 4's single-threshold setter keeps working: it changes the idle time only, moving the others up if they would no longer fit.
CREATE OR REPLACE FUNCTION public.owner_time_set_idle_threshold(_seconds integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE cur jsonb := public.staff_time_activity_config(); away integer; reminder integer;
BEGIN
  PERFORM public.staff_time_owner();
  IF _seconds IS NULL OR _seconds < 60 OR _seconds > 3600 THEN RAISE EXCEPTION 'Choose a threshold between 1 and 60 minutes'; END IF;
  away := greatest((cur->>'away_seconds')::integer, _seconds + 60); reminder := greatest((cur->>'reminder_seconds')::integer, away);
  PERFORM public.owner_time_set_activity_settings(_seconds, away, reminder);
  RETURN jsonb_build_object('threshold_seconds', public.staff_time_idle_threshold());
END $$;

REVOKE ALL ON FUNCTION public.staff_time_activity_guard(), public.staff_time_activity_config(), public.staff_time_offline_after(), public.staff_time_last_heard(uuid, uuid), public.staff_time_live(uuid),
  public.staff_presence_beat(uuid, boolean, boolean), public.staff_inactivity_begin(text, uuid, integer, timestamptz), public.staff_idle_request_review(uuid, text),
  public.owner_idle_review_decide(uuid, boolean, text), public.owner_idle_reviews(text), public.owner_time_live_status(), public.owner_time_set_activity_settings(integer, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.staff_presence_beat(uuid, boolean, boolean), public.staff_inactivity_begin(text, uuid, integer, timestamptz), public.staff_idle_request_review(uuid, text),
  public.owner_idle_review_decide(uuid, boolean, text), public.owner_idle_reviews(text), public.owner_time_live_status(), public.owner_time_set_activity_settings(integer, integer, integer) TO authenticated, service_role;
