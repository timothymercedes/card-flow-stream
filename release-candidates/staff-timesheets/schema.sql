-- Staff timesheets (applied to the live database Dec 7 2026 with the Owner's approval): clock in/out, breaks, corrections, and a
-- per-minute record of whether the staff area saw any interaction while clocked in.
-- Adds five new tables and their functions; changes no existing table, policy, function or grant.
-- Clocked time and detected interaction are stored separately and nothing here ever subtracts one from the other.

CREATE TABLE public.staff_time_policy_acks (
  user_id uuid NOT NULL, policy_version integer NOT NULL, acknowledged_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, policy_version)
);
CREATE TABLE public.staff_shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id uuid NOT NULL,
  staff_role text NOT NULL,
  clock_in timestamptz NOT NULL DEFAULT now(),            -- as recorded; never edited
  clock_out timestamptz,                                  -- as recorded; set once
  adjusted_clock_in timestamptz,                          -- only from an Owner-approved correction
  adjusted_clock_out timestamptz,
  adjusted_by uuid,                                       -- the correction that set them
  from_correction boolean NOT NULL DEFAULT false,         -- a missed shift added by an approved correction
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (clock_out IS NULL OR clock_out >= clock_in),
  CHECK (adjusted_clock_out IS NULL OR adjusted_clock_in IS NULL OR adjusted_clock_out > adjusted_clock_in)
);
-- One open shift per person: no duplicate or overlapping clock-ins.
CREATE UNIQUE INDEX staff_shifts_one_open ON public.staff_shifts (staff_id) WHERE clock_out IS NULL;
CREATE INDEX staff_shifts_staff_time ON public.staff_shifts (staff_id, clock_in DESC);
CREATE TABLE public.staff_shift_breaks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shift_id uuid NOT NULL REFERENCES public.staff_shifts(id),
  staff_id uuid NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  CHECK (ended_at IS NULL OR ended_at >= started_at)
);
CREATE UNIQUE INDEX staff_shift_breaks_one_open ON public.staff_shift_breaks (shift_id) WHERE ended_at IS NULL;
-- One row per minute in which the staff area was open and reporting during a shift. `interacted` says only
-- whether anything was clicked, tapped or typed in that minute: never what, where or how much. A minute with no
-- row means the app was in the background, asleep or offline, which is not treated as inactivity.
CREATE TABLE public.staff_shift_activity (
  shift_id uuid NOT NULL REFERENCES public.staff_shifts(id),
  staff_id uuid NOT NULL,
  minute timestamptz NOT NULL,
  interacted boolean NOT NULL,
  PRIMARY KEY (shift_id, minute)
);
CREATE TABLE public.staff_time_corrections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shift_id uuid REFERENCES public.staff_shifts(id),       -- NULL = a shift that was never clocked
  staff_id uuid NOT NULL,
  original_clock_in timestamptz, original_clock_out timestamptz,
  requested_clock_in timestamptz NOT NULL, requested_clock_out timestamptz NOT NULL,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  decided_by uuid, decided_at timestamptz, decision_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (requested_clock_out > requested_clock_in)
);
CREATE UNIQUE INDEX staff_time_corrections_one_pending ON public.staff_time_corrections (shift_id) WHERE status = 'pending' AND shift_id IS NOT NULL;

-- Nobody reads or writes these tables directly; only the functions below can.
REVOKE ALL ON public.staff_time_policy_acks, public.staff_shifts, public.staff_shift_breaks, public.staff_shift_activity, public.staff_time_corrections FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.staff_time_policy_acks, public.staff_shifts, public.staff_shift_breaks, public.staff_shift_activity, public.staff_time_corrections TO service_role;
ALTER TABLE public.staff_time_policy_acks ENABLE ROW LEVEL SECURITY;  ALTER TABLE public.staff_time_policy_acks FORCE ROW LEVEL SECURITY;
ALTER TABLE public.staff_shifts ENABLE ROW LEVEL SECURITY;            ALTER TABLE public.staff_shifts FORCE ROW LEVEL SECURITY;
ALTER TABLE public.staff_shift_breaks ENABLE ROW LEVEL SECURITY;      ALTER TABLE public.staff_shift_breaks FORCE ROW LEVEL SECURITY;
ALTER TABLE public.staff_shift_activity ENABLE ROW LEVEL SECURITY;    ALTER TABLE public.staff_shift_activity FORCE ROW LEVEL SECURITY;
ALTER TABLE public.staff_time_corrections ENABLE ROW LEVEL SECURITY;  ALTER TABLE public.staff_time_corrections FORCE ROW LEVEL SECURITY;

-- Records are kept: nothing is deleted, recorded clock times are never rewritten, and decided corrections are final.
CREATE FUNCTION public.staff_time_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN RAISE EXCEPTION 'Timesheet records cannot be removed'; END IF;
  -- One block per table: a row's columns are only looked at inside the block for its own table.
  IF TG_TABLE_NAME = 'staff_shifts' THEN
    IF NEW.clock_in IS DISTINCT FROM OLD.clock_in OR NEW.staff_id IS DISTINCT FROM OLD.staff_id OR (OLD.clock_out IS NOT NULL AND NEW.clock_out IS DISTINCT FROM OLD.clock_out) THEN RAISE EXCEPTION 'Recorded clock times cannot be changed'; END IF;
  ELSIF TG_TABLE_NAME = 'staff_shift_breaks' THEN
    IF NEW.started_at IS DISTINCT FROM OLD.started_at OR NEW.shift_id IS DISTINCT FROM OLD.shift_id OR (OLD.ended_at IS NOT NULL AND NEW.ended_at IS DISTINCT FROM OLD.ended_at) THEN RAISE EXCEPTION 'Recorded break times cannot be changed'; END IF;
  ELSIF TG_TABLE_NAME = 'staff_time_corrections' THEN
    IF OLD.status <> 'pending' OR NEW.requested_clock_in IS DISTINCT FROM OLD.requested_clock_in OR NEW.requested_clock_out IS DISTINCT FROM OLD.requested_clock_out OR NEW.staff_id IS DISTINCT FROM OLD.staff_id
       OR NEW.reason IS DISTINCT FROM OLD.reason OR NEW.original_clock_in IS DISTINCT FROM OLD.original_clock_in OR NEW.original_clock_out IS DISTINCT FROM OLD.original_clock_out THEN RAISE EXCEPTION 'A correction request cannot be rewritten'; END IF;
  ELSIF TG_TABLE_NAME = 'staff_shift_activity' THEN
    IF NEW.minute IS DISTINCT FROM OLD.minute OR NEW.shift_id IS DISTINCT FROM OLD.shift_id OR (OLD.interacted AND NOT NEW.interacted) THEN RAISE EXCEPTION 'Recorded activity cannot be changed'; END IF;
  ELSE
    RAISE EXCEPTION 'An acknowledgment cannot be changed';
  END IF;
  RETURN NEW;
END $$;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['staff_time_policy_acks','staff_shifts','staff_shift_breaks','staff_shift_activity','staff_time_corrections'] LOOP
    EXECUTE format('CREATE TRIGGER staff_time_guard_row BEFORE UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.staff_time_guard()', t);
    EXECUTE format('CREATE TRIGGER staff_time_guard_truncate BEFORE TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.staff_time_guard()', t);
  END LOOP; END $$;

-- ---- internal helpers ------------------------------------------------------------------------------
CREATE FUNCTION public.staff_time_policy_version() RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = public AS $$ SELECT 1 $$;
CREATE FUNCTION public.staff_time_role(_uid uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT role::text FROM public.user_roles WHERE user_id = _uid AND role::text IN ('owner','admin','moderator','support')
  ORDER BY array_position(ARRAY['owner','admin','moderator','support'], role::text) LIMIT 1 $$;
CREATE FUNCTION public.staff_time_me() RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF public.staff_time_role(uid) IS NULL THEN RAISE EXCEPTION 'Staff access required'; END IF;
  RETURN uid;
END $$;
CREATE FUNCTION public.staff_time_owner() RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid();
BEGIN
  IF uid IS NULL OR NOT public.has_role(uid, 'owner'::public.app_role) THEN RAISE EXCEPTION 'Owner access required'; END IF;
  RETURN uid;
END $$;
-- One shift as the screens show it. Clocked time and break time come from the clock; the three minute counts are
-- information only and are never subtracted from anything.
CREATE FUNCTION public.staff_time_shift_json(s public.staff_shifts) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('id', s.id, 'staff_id', s.staff_id, 'staff_role', s.staff_role,
    'clock_in', coalesce(s.adjusted_clock_in, s.clock_in), 'clock_out', CASE WHEN s.clock_out IS NULL THEN NULL ELSE coalesce(s.adjusted_clock_out, s.clock_out) END,
    'recorded_clock_in', s.clock_in, 'recorded_clock_out', s.clock_out, 'corrected', s.adjusted_by IS NOT NULL, 'from_correction', s.from_correction,
    'breaks', coalesce((SELECT jsonb_agg(jsonb_build_object('started_at', b.started_at, 'ended_at', b.ended_at) ORDER BY b.started_at) FROM public.staff_shift_breaks b WHERE b.shift_id = s.id), '[]'::jsonb),
    'interaction_minutes', (SELECT count(*) FROM public.staff_shift_activity a WHERE a.shift_id = s.id AND a.interacted),
    'no_interaction_minutes', (SELECT count(*) FROM public.staff_shift_activity a WHERE a.shift_id = s.id AND NOT a.interacted),
    'pending_correction', EXISTS (SELECT 1 FROM public.staff_time_corrections c WHERE c.shift_id = s.id AND c.status = 'pending')) $$;

-- ---- staff: their own time only ----------------------------------------------------------------------
CREATE FUNCTION public.staff_time_status() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); r text; s public.staff_shifts; b public.staff_shift_breaks;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  r := public.staff_time_role(uid);
  IF r IS NULL THEN RETURN jsonb_build_object('is_staff', false); END IF;
  SELECT * INTO s FROM public.staff_shifts WHERE staff_id = uid AND clock_out IS NULL;
  SELECT * INTO b FROM public.staff_shift_breaks WHERE shift_id = s.id AND ended_at IS NULL;
  RETURN jsonb_build_object('is_staff', true, 'role', r, 'is_owner', r = 'owner', 'policy_version', public.staff_time_policy_version(),
    'acknowledged', EXISTS (SELECT 1 FROM public.staff_time_policy_acks a WHERE a.user_id = uid AND a.policy_version = public.staff_time_policy_version()),
    'shift', CASE WHEN s.id IS NULL THEN NULL ELSE jsonb_build_object('id', s.id, 'clock_in', s.clock_in, 'break_started_at', b.started_at) END, 'now', now());
END $$;

CREATE FUNCTION public.staff_time_acknowledge(_version integer) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := public.staff_time_me();
BEGIN
  IF _version IS DISTINCT FROM public.staff_time_policy_version() THEN RAISE EXCEPTION 'Read the current monitoring notice first'; END IF;
  INSERT INTO public.staff_time_policy_acks(user_id, policy_version) VALUES (uid, _version) ON CONFLICT DO NOTHING;
END $$;

CREATE FUNCTION public.staff_clock_in() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := public.staff_time_me(); s public.staff_shifts;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('staff_time:' || uid::text, 0));
  IF NOT EXISTS (SELECT 1 FROM public.staff_time_policy_acks a WHERE a.user_id = uid AND a.policy_version = public.staff_time_policy_version()) THEN RAISE EXCEPTION 'Acknowledge the monitoring notice before clocking in'; END IF;
  IF EXISTS (SELECT 1 FROM public.staff_shifts WHERE staff_id = uid AND clock_out IS NULL) THEN RAISE EXCEPTION 'You are already clocked in'; END IF;
  INSERT INTO public.staff_shifts(staff_id, staff_role) VALUES (uid, public.staff_time_role(uid)) RETURNING * INTO s;
  RETURN jsonb_build_object('id', s.id, 'clock_in', s.clock_in);
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'You are already clocked in';
END $$;

-- Clocking out stays possible after a role is removed, so no shift is left open forever.
CREATE FUNCTION public.staff_clock_out() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); s public.staff_shifts;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  SELECT * INTO s FROM public.staff_shifts WHERE staff_id = uid AND clock_out IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'You are not clocked in'; END IF;
  UPDATE public.staff_shift_breaks SET ended_at = now() WHERE shift_id = s.id AND ended_at IS NULL;
  UPDATE public.staff_shifts SET clock_out = now() WHERE id = s.id RETURNING * INTO s;
  RETURN jsonb_build_object('id', s.id, 'clock_in', s.clock_in, 'clock_out', s.clock_out);
END $$;

CREATE FUNCTION public.staff_break_start() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := public.staff_time_me(); sid uuid; b public.staff_shift_breaks;
BEGIN
  SELECT id INTO sid FROM public.staff_shifts WHERE staff_id = uid AND clock_out IS NULL FOR UPDATE;
  IF sid IS NULL THEN RAISE EXCEPTION 'Clock in before starting a break'; END IF;
  IF EXISTS (SELECT 1 FROM public.staff_shift_breaks WHERE shift_id = sid AND ended_at IS NULL) THEN RAISE EXCEPTION 'You are already on a break'; END IF;
  INSERT INTO public.staff_shift_breaks(shift_id, staff_id) VALUES (sid, uid) RETURNING * INTO b;
  RETURN jsonb_build_object('started_at', b.started_at);
END $$;

CREATE FUNCTION public.staff_break_end() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); b public.staff_shift_breaks;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  UPDATE public.staff_shift_breaks SET ended_at = now() WHERE staff_id = uid AND ended_at IS NULL RETURNING * INTO b;
  IF NOT FOUND THEN RAISE EXCEPTION 'You are not on a break'; END IF;
  RETURN jsonb_build_object('started_at', b.started_at, 'ended_at', b.ended_at);
END $$;

-- Called by the staff area about once a minute while it is open and connected. Records nothing unless the
-- person is clocked in, not on a break, still staff and has acknowledged the notice.
CREATE FUNCTION public.staff_activity_ping(_interacted boolean) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); sid uuid;
BEGIN
  IF uid IS NULL OR public.staff_time_role(uid) IS NULL THEN RETURN false; END IF;
  SELECT id INTO sid FROM public.staff_shifts WHERE staff_id = uid AND clock_out IS NULL;
  IF sid IS NULL OR EXISTS (SELECT 1 FROM public.staff_shift_breaks WHERE shift_id = sid AND ended_at IS NULL) THEN RETURN false; END IF;
  INSERT INTO public.staff_shift_activity(shift_id, staff_id, minute, interacted) VALUES (sid, uid, date_trunc('minute', now()), coalesce(_interacted, false))
  ON CONFLICT (shift_id, minute) DO UPDATE SET interacted = public.staff_shift_activity.interacted OR EXCLUDED.interacted;
  RETURN true;
END $$;

CREATE FUNCTION public.staff_time_my_shifts(_from timestamptz, _to timestamptz) RETURNS SETOF jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := public.staff_time_me();
BEGIN
  RETURN QUERY SELECT public.staff_time_shift_json(s) FROM public.staff_shifts s
    WHERE s.staff_id = uid AND coalesce(s.adjusted_clock_in, s.clock_in) < _to AND coalesce(s.adjusted_clock_out, s.clock_out, now()) >= _from
    ORDER BY coalesce(s.adjusted_clock_in, s.clock_in) LIMIT 400;
END $$;

CREATE FUNCTION public.staff_time_my_corrections() RETURNS SETOF jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := public.staff_time_me();
BEGIN
  RETURN QUERY SELECT to_jsonb(c) - 'decided_by' FROM public.staff_time_corrections c WHERE c.staff_id = uid ORDER BY c.created_at DESC LIMIT 100;
END $$;

-- Ask the Owner to correct a finished shift, or to add one that was never clocked (_shift NULL).
CREATE FUNCTION public.staff_time_request_correction(_shift uuid, _clock_in timestamptz, _clock_out timestamptz, _reason text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := public.staff_time_me(); s public.staff_shifts; cid uuid;
BEGIN
  IF length(btrim(coalesce(_reason, ''))) < 10 THEN RAISE EXCEPTION 'Explain the correction in a sentence'; END IF;
  IF _clock_in IS NULL OR _clock_out IS NULL OR _clock_out <= _clock_in THEN RAISE EXCEPTION 'The end must be after the start'; END IF;
  IF _clock_out > now() + interval '1 minute' THEN RAISE EXCEPTION 'A correction cannot be in the future'; END IF;
  IF _clock_out - _clock_in > interval '24 hours' THEN RAISE EXCEPTION 'A shift cannot be longer than 24 hours'; END IF;
  IF _shift IS NOT NULL THEN
    SELECT * INTO s FROM public.staff_shifts WHERE id = _shift AND staff_id = uid;
    IF NOT FOUND THEN RAISE EXCEPTION 'That shift is not yours'; END IF;
    IF s.clock_out IS NULL THEN RAISE EXCEPTION 'Clock out before asking for a correction'; END IF;
    IF EXISTS (SELECT 1 FROM public.staff_time_corrections WHERE shift_id = _shift AND status = 'pending') THEN RAISE EXCEPTION 'A correction for this shift is already waiting'; END IF;
  END IF;
  INSERT INTO public.staff_time_corrections(shift_id, staff_id, original_clock_in, original_clock_out, requested_clock_in, requested_clock_out, reason)
  VALUES (_shift, uid, coalesce(s.adjusted_clock_in, s.clock_in), coalesce(s.adjusted_clock_out, s.clock_out), _clock_in, _clock_out, btrim(_reason)) RETURNING id INTO cid;
  RETURN cid;
END $$;

-- ---- Owner only ------------------------------------------------------------------------------------
CREATE FUNCTION public.owner_time_shifts(_from timestamptz, _to timestamptz) RETURNS SETOF jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.staff_time_owner();
  RETURN QUERY SELECT public.staff_time_shift_json(s) FROM public.staff_shifts s
    WHERE coalesce(s.adjusted_clock_in, s.clock_in) < _to AND coalesce(s.adjusted_clock_out, s.clock_out, now()) >= _from
    ORDER BY coalesce(s.adjusted_clock_in, s.clock_in) LIMIT 2000;
END $$;

CREATE FUNCTION public.owner_time_corrections(_status text DEFAULT 'pending') RETURNS SETOF jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.staff_time_owner();
  RETURN QUERY SELECT to_jsonb(c) FROM public.staff_time_corrections c WHERE _status IS NULL OR c.status = _status ORDER BY c.created_at DESC LIMIT 300;
END $$;

CREATE FUNCTION public.owner_time_decide(_correction uuid, _approve boolean, _note text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := public.staff_time_owner(); c public.staff_time_corrections; sid uuid;
BEGIN
  SELECT * INTO c FROM public.staff_time_corrections WHERE id = _correction FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Correction not found'; END IF;
  -- One decision or clock-in per staff member at a time, so two at once cannot both pass the overlap check.
  PERFORM pg_advisory_xact_lock(hashtextextended('staff_time:' || c.staff_id::text, 0));
  IF c.status <> 'pending' THEN RAISE EXCEPTION 'This correction was already decided'; END IF;
  IF c.staff_id = uid THEN RAISE EXCEPTION 'You cannot decide your own correction'; END IF;
  IF NOT coalesce(_approve, false) AND length(btrim(coalesce(_note, ''))) < 5 THEN RAISE EXCEPTION 'Say why the correction is rejected'; END IF;
  IF _approve THEN
    IF EXISTS (SELECT 1 FROM public.staff_shifts o WHERE o.staff_id = c.staff_id AND o.id IS DISTINCT FROM c.shift_id
       AND coalesce(o.adjusted_clock_in, o.clock_in) < c.requested_clock_out AND coalesce(o.adjusted_clock_out, o.clock_out, now()) > c.requested_clock_in) THEN
      RAISE EXCEPTION 'The corrected times overlap another shift';
    END IF;
    IF c.shift_id IS NULL THEN
      INSERT INTO public.staff_shifts(staff_id, staff_role, clock_in, clock_out, adjusted_clock_in, adjusted_clock_out, adjusted_by, from_correction)
      VALUES (c.staff_id, coalesce(public.staff_time_role(c.staff_id), 'former staff'), c.requested_clock_in, c.requested_clock_out, c.requested_clock_in, c.requested_clock_out, c.id, true) RETURNING id INTO sid;
    ELSE
      UPDATE public.staff_shifts SET adjusted_clock_in = c.requested_clock_in, adjusted_clock_out = c.requested_clock_out, adjusted_by = c.id WHERE id = c.shift_id;
      sid := c.shift_id;
    END IF;
  END IF;
  UPDATE public.staff_time_corrections SET status = CASE WHEN _approve THEN 'approved' ELSE 'rejected' END, decided_by = uid, decided_at = now(), decision_note = nullif(btrim(coalesce(_note, '')), ''),
    shift_id = coalesce(shift_id, sid) WHERE id = c.id;
  PERFORM public.notify_user(_user_id => c.staff_id, _type => 'timesheet', _category => 'account',
    _body => CASE WHEN _approve THEN 'Your timesheet correction was approved.' ELSE 'Your timesheet correction was not approved. Open your timesheet to see why.' END, _link => '/admin/timesheet');
  RETURN jsonb_build_object('ok', true, 'shift_id', sid);
END $$;

-- What a shift looked like minute by minute, and the staff actions already kept in the admin action history
-- during it (action name, what kind of record, and the time only; never its contents or the reason text).
CREATE FUNCTION public.owner_time_shift_detail(_shift uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.staff_shifts;
BEGIN
  PERFORM public.staff_time_owner();
  SELECT * INTO s FROM public.staff_shifts WHERE id = _shift;
  IF NOT FOUND THEN RAISE EXCEPTION 'Shift not found'; END IF;
  RETURN jsonb_build_object('shift', public.staff_time_shift_json(s),
    'minutes', coalesce((SELECT jsonb_agg(jsonb_build_object('minute', a.minute, 'interacted', a.interacted) ORDER BY a.minute) FROM public.staff_shift_activity a WHERE a.shift_id = s.id), '[]'::jsonb),
    'work', coalesce((SELECT jsonb_agg(jsonb_build_object('at', l.created_at, 'action', l.action, 'record', l.target_table) ORDER BY l.created_at)
      FROM (SELECT created_at, action, target_table FROM public.admin_action_log WHERE admin_id = s.staff_id AND created_at >= s.clock_in AND created_at <= coalesce(s.clock_out, now()) ORDER BY created_at LIMIT 500) l), '[]'::jsonb));
END $$;

REVOKE ALL ON FUNCTION public.staff_time_guard(), public.staff_time_policy_version(), public.staff_time_role(uuid), public.staff_time_me(), public.staff_time_owner(), public.staff_time_shift_json(public.staff_shifts),
  public.staff_time_status(), public.staff_time_acknowledge(integer), public.staff_clock_in(), public.staff_clock_out(), public.staff_break_start(), public.staff_break_end(), public.staff_activity_ping(boolean),
  public.staff_time_my_shifts(timestamptz, timestamptz), public.staff_time_my_corrections(), public.staff_time_request_correction(uuid, timestamptz, timestamptz, text),
  public.owner_time_shifts(timestamptz, timestamptz), public.owner_time_corrections(text), public.owner_time_decide(uuid, boolean, text), public.owner_time_shift_detail(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.staff_time_status(), public.staff_time_acknowledge(integer), public.staff_clock_in(), public.staff_clock_out(), public.staff_break_start(), public.staff_break_end(), public.staff_activity_ping(boolean),
  public.staff_time_my_shifts(timestamptz, timestamptz), public.staff_time_my_corrections(), public.staff_time_request_correction(uuid, timestamptz, timestamptz, text),
  public.owner_time_shifts(timestamptz, timestamptz), public.owner_time_corrections(text), public.owner_time_decide(uuid, boolean, text), public.owner_time_shift_detail(uuid) TO authenticated, service_role;
