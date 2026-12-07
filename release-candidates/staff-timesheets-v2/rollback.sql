-- Returns the timesheets to step 1 exactly: removes the reviewer table and functions and restores the four step-1 functions.
-- Reviewer appointments are removed with it; corrections a reviewer already decided stay decided.
DROP FUNCTION IF EXISTS public.owner_time_set_reviewer(uuid, boolean), public.owner_time_reviewers(), public.staff_time_review_decide(uuid, boolean, text), public.staff_time_review_queue();
CREATE OR REPLACE FUNCTION public.staff_time_shift_json(s public.staff_shifts) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('id', s.id, 'staff_id', s.staff_id, 'staff_role', s.staff_role,
    'clock_in', coalesce(s.adjusted_clock_in, s.clock_in), 'clock_out', CASE WHEN s.clock_out IS NULL THEN NULL ELSE coalesce(s.adjusted_clock_out, s.clock_out) END,
    'recorded_clock_in', s.clock_in, 'recorded_clock_out', s.clock_out, 'corrected', s.adjusted_by IS NOT NULL, 'from_correction', s.from_correction,
    'breaks', coalesce((SELECT jsonb_agg(jsonb_build_object('started_at', b.started_at, 'ended_at', b.ended_at) ORDER BY b.started_at) FROM public.staff_shift_breaks b WHERE b.shift_id = s.id), '[]'::jsonb),
    'interaction_minutes', (SELECT count(*) FROM public.staff_shift_activity a WHERE a.shift_id = s.id AND a.interacted),
    'no_interaction_minutes', (SELECT count(*) FROM public.staff_shift_activity a WHERE a.shift_id = s.id AND NOT a.interacted),
    'pending_correction', EXISTS (SELECT 1 FROM public.staff_time_corrections c WHERE c.shift_id = s.id AND c.status = 'pending')) $$;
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
    'shift', CASE WHEN s.id IS NULL THEN NULL ELSE jsonb_build_object('id', s.id, 'clock_in', s.clock_in, 'break_started_at', b.started_at) END, 'now', now());
END $$;
CREATE OR REPLACE FUNCTION public.staff_time_request_correction(_shift uuid, _clock_in timestamptz, _clock_out timestamptz, _reason text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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
CREATE OR REPLACE FUNCTION public.owner_time_decide(_correction uuid, _approve boolean, _note text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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
DROP FUNCTION IF EXISTS public.staff_time_apply_decision(uuid, boolean, text, uuid), public.staff_time_is_reviewer(uuid);
DROP TABLE IF EXISTS public.staff_time_reviewers;
DROP FUNCTION IF EXISTS public.staff_time_reviewer_guard();
