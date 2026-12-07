-- Returns the five replaced functions exactly to steps 1-2 (0137/0138) and removes what step 4 added.
-- The two idle tables are dropped only while they hold no idle period; once real periods exist they are kept,
-- locked as before, so no recorded period is ever destroyed by a rollback.
CREATE OR REPLACE FUNCTION public.staff_time_policy_version() RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = public AS $$ SELECT 1 $$;
CREATE OR REPLACE FUNCTION public.staff_clock_out() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); s public.staff_shifts;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  SELECT * INTO s FROM public.staff_shifts WHERE staff_id = uid AND clock_out IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'You are not clocked in'; END IF;
  UPDATE public.staff_shift_breaks SET ended_at = now() WHERE shift_id = s.id AND ended_at IS NULL;
  UPDATE public.staff_shifts SET clock_out = now() WHERE id = s.id RETURNING * INTO s;
  RETURN jsonb_build_object('id', s.id, 'clock_in', s.clock_in, 'clock_out', s.clock_out);
END $$;
CREATE OR REPLACE FUNCTION public.staff_break_start() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := public.staff_time_me(); sid uuid; b public.staff_shift_breaks;
BEGIN
  SELECT id INTO sid FROM public.staff_shifts WHERE staff_id = uid AND clock_out IS NULL FOR UPDATE;
  IF sid IS NULL THEN RAISE EXCEPTION 'Clock in before starting a break'; END IF;
  IF EXISTS (SELECT 1 FROM public.staff_shift_breaks WHERE shift_id = sid AND ended_at IS NULL) THEN RAISE EXCEPTION 'You are already on a break'; END IF;
  INSERT INTO public.staff_shift_breaks(shift_id, staff_id) VALUES (sid, uid) RETURNING * INTO b;
  RETURN jsonb_build_object('started_at', b.started_at);
END $$;
CREATE OR REPLACE FUNCTION public.staff_time_shift_json(s public.staff_shifts) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('id', s.id, 'staff_id', s.staff_id, 'staff_role', s.staff_role,
    'clock_in', coalesce(s.adjusted_clock_in, s.clock_in), 'clock_out', CASE WHEN s.clock_out IS NULL THEN NULL ELSE coalesce(s.adjusted_clock_out, s.clock_out) END,
    'recorded_clock_in', s.clock_in, 'recorded_clock_out', s.clock_out, 'corrected', s.adjusted_by IS NOT NULL, 'from_correction', s.from_correction,
    'breaks', coalesce((SELECT jsonb_agg(jsonb_build_object('started_at', b.started_at, 'ended_at', b.ended_at) ORDER BY b.started_at) FROM public.staff_shift_breaks b WHERE b.shift_id = s.id), '[]'::jsonb),
    'interaction_minutes', (SELECT count(*) FROM public.staff_shift_activity a WHERE a.shift_id = s.id AND a.interacted),
    'no_interaction_minutes', (SELECT count(*) FROM public.staff_shift_activity a WHERE a.shift_id = s.id AND NOT a.interacted),
    'recorded_actions', CASE WHEN s.from_correction THEN 0 ELSE (SELECT count(*) FROM public.admin_action_log l WHERE l.admin_id = s.staff_id AND l.created_at >= s.clock_in AND l.created_at <= coalesce(s.clock_out, now())) END,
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
    'shift', CASE WHEN s.id IS NULL THEN NULL ELSE jsonb_build_object('id', s.id, 'clock_in', s.clock_in, 'break_started_at', b.started_at) END, 'now', now(),
    'is_reviewer', public.staff_time_is_reviewer(uid),
    -- Told to the Owner only: whether anyone can currently decide their own corrections.
    'has_reviewer', CASE WHEN r = 'owner' THEN EXISTS (SELECT 1 FROM public.staff_time_reviewers v WHERE v.ended_at IS NULL AND public.staff_time_is_reviewer(v.reviewer_id)) END);
END $$;
DROP FUNCTION public.staff_idle_begin(text, uuid, integer, timestamptz), public.staff_idle_confirm(uuid), public.staff_idle_end(uuid, integer, timestamptz), public.owner_time_set_idle_threshold(integer), public.staff_time_idle_close(uuid, text);
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.staff_shift_idle_periods) THEN
    RAISE NOTICE 'Idle periods exist: the two idle tables and their guards are kept.';
  ELSE
    DROP TABLE public.staff_shift_idle_periods, public.staff_time_idle_settings;
    DROP FUNCTION public.staff_time_idle_guard(), public.staff_time_idle_threshold(), public.staff_time_idle_stale();
  END IF;
END $$;
