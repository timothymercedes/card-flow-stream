-- Returns the five replaced functions exactly to step 4 and removes what step 5 added. Rehearsal and pre-use only:
-- once activity records, explanations or changed settings exist, the tables that hold them are kept and nothing recorded is removed.
-- Production switch-off is recovery.sql, which only closes the entry points.
CREATE OR REPLACE FUNCTION public.staff_time_policy_version() RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = public AS $$ SELECT 2 $$;
CREATE OR REPLACE FUNCTION public.staff_time_idle_threshold() RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT threshold_seconds FROM public.staff_time_idle_settings ORDER BY set_at DESC, id LIMIT 1), 180) $$;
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
CREATE OR REPLACE FUNCTION public.owner_time_set_idle_threshold(_seconds integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := public.staff_time_owner();
BEGIN
  IF _seconds IS NULL OR _seconds < 60 OR _seconds > 3600 THEN RAISE EXCEPTION 'Choose a threshold between 1 and 60 minutes'; END IF;
  IF _seconds <> public.staff_time_idle_threshold() THEN INSERT INTO public.staff_time_idle_settings(threshold_seconds, set_by) VALUES (_seconds, uid); END IF;
  RETURN jsonb_build_object('threshold_seconds', public.staff_time_idle_threshold());
END $$;
DROP FUNCTION public.staff_presence_beat(uuid, boolean, boolean), public.staff_inactivity_begin(text, uuid, integer, timestamptz), public.staff_idle_request_review(uuid, text),
  public.owner_idle_review_decide(uuid, boolean, text), public.owner_idle_reviews(text), public.owner_time_live_status(), public.owner_time_set_activity_settings(integer, integer, integer),
  public.staff_time_live(uuid), public.staff_time_last_heard(uuid, uuid), public.staff_time_offline_after(), public.staff_time_activity_config();
DROP TABLE public.staff_time_presence;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.staff_idle_reviews) OR (SELECT count(*) FROM public.staff_time_activity_settings) > 1
     OR EXISTS (SELECT 1 FROM public.staff_shift_idle_periods WHERE kind = 'disconnected' OR end_reason IN ('disconnected', 'reconnected')) THEN
    RAISE NOTICE 'Activity records exist: the settings history, explanations and widened value lists are kept.';
  ELSE
    DROP TABLE public.staff_idle_reviews, public.staff_time_activity_settings;
    DROP FUNCTION public.staff_time_activity_guard();
    ALTER TABLE public.staff_shift_idle_periods DROP CONSTRAINT staff_shift_idle_periods_kind_check;
    ALTER TABLE public.staff_shift_idle_periods ADD CONSTRAINT staff_shift_idle_periods_kind_check CHECK (kind IN ('idle', 'away'));
    ALTER TABLE public.staff_shift_idle_periods DROP CONSTRAINT staff_shift_idle_periods_end_reason_check;
    ALTER TABLE public.staff_shift_idle_periods ADD CONSTRAINT staff_shift_idle_periods_end_reason_check CHECK (end_reason IN ('resumed', 'returned', 'break', 'clock_out', 'switched'));
  END IF;
END $$;
