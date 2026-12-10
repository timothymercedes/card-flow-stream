-- Separate weekly free live-show boosts for approved sellers. Paid promotion fields and payment steps are untouched.
ALTER TABLE public.live_streams ADD COLUMN free_promotion_until timestamptz;
COMMENT ON COLUMN public.live_streams.free_promotion_until IS 'Server-set end of the seller free show boost; ranking ignores it once expired. Browsers cannot change it.';

CREATE TABLE public.live_show_boost_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  allowance_per_week integer NOT NULL DEFAULT 1 CHECK (allowance_per_week BETWEEN 1 AND 10),
  duration_minutes integer NOT NULL DEFAULT 60 CHECK (duration_minutes BETWEEN 5 AND 240),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid);
GRANT SELECT ON public.live_show_boost_settings TO authenticated;
GRANT ALL ON public.live_show_boost_settings TO service_role;
ALTER TABLE public.live_show_boost_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_show_boost_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY "Signed-in members read live-show boost allowance" ON public.live_show_boost_settings
  FOR SELECT TO authenticated USING ((select auth.uid()) IS NOT NULL);
INSERT INTO public.live_show_boost_settings(id) VALUES (true);

CREATE TABLE public.live_show_free_boosts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  stream_id uuid NOT NULL,
  seller_id uuid NOT NULL,
  week_start timestamptz NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  duration_minutes integer NOT NULL CHECK (duration_minutes BETWEEN 5 AND 240),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT live_show_free_boost_once_per_show_week UNIQUE (stream_id, week_start));
CREATE INDEX live_show_free_boosts_seller_week ON public.live_show_free_boosts(seller_id, week_start);
GRANT SELECT ON public.live_show_free_boosts TO authenticated;
GRANT ALL ON public.live_show_free_boosts TO service_role;
ALTER TABLE public.live_show_free_boosts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_show_free_boosts FORCE ROW LEVEL SECURITY;
CREATE POLICY "Seller and Owner read free show boost history" ON public.live_show_free_boosts
  FOR SELECT TO authenticated USING (seller_id = (select auth.uid()) OR (select public.has_role((select auth.uid()), 'owner')));

-- A browser can neither schedule a boost nor extend one. The claim function and trusted service steps pass.
CREATE FUNCTION public.live_show_free_boost_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') AND (
    (TG_OP = 'INSERT' AND NEW.free_promotion_until IS NOT NULL) OR
    (TG_OP = 'UPDATE' AND NEW.free_promotion_until IS DISTINCT FROM OLD.free_promotion_until)
  ) THEN RAISE EXCEPTION 'Free promotion is controlled by the weekly claim step' USING ERRCODE = '42501'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER live_show_free_boost_guard BEFORE INSERT OR UPDATE ON public.live_streams
  FOR EACH ROW EXECUTE FUNCTION public.live_show_free_boost_guard();

CREATE FUNCTION public.live_show_free_boost_status(_stream_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE uid uuid := auth.uid(); cfg public.live_show_boost_settings%ROWTYPE;
  s public.live_streams%ROWTYPE; week timestamptz; used integer; reason text := NULL; already boolean;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO cfg FROM public.live_show_boost_settings WHERE id;
  SELECT * INTO s FROM public.live_streams WHERE id = _stream_id;
  IF NOT FOUND OR s.seller_id <> uid THEN reason := 'unavailable';
  ELSIF s.status <> 'live' THEN reason := 'not_live';
  ELSIF s.is_private OR s.is_demo THEN reason := 'not_public';
  ELSIF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = uid AND p.seller_status = 'approved') THEN reason := 'not_approved';
  END IF;
  week := (date_trunc('week', now() AT TIME ZONE 'America/New_York') AT TIME ZONE 'America/New_York');
  SELECT count(*) INTO used FROM public.live_show_free_boosts b WHERE b.seller_id = uid AND b.week_start = week;
  already := EXISTS (SELECT 1 FROM public.live_show_free_boosts b WHERE b.stream_id = _stream_id AND b.week_start = week);
  IF reason IS NULL AND s.free_promotion_until > now() THEN reason := 'active';
  ELSIF reason IS NULL AND already THEN reason := 'already_claimed';
  ELSIF reason IS NULL AND used >= cfg.allowance_per_week THEN reason := 'week_used';
  END IF;
  RETURN jsonb_build_object('eligible', reason IS NULL, 'reason', reason, 'allowance', cfg.allowance_per_week,
    'used', used, 'remaining', greatest(0, cfg.allowance_per_week - used), 'duration_minutes', cfg.duration_minutes,
    'week_start', week, 'active_until', CASE WHEN s.free_promotion_until > now() THEN s.free_promotion_until END,
    'next_reset', (week + interval '7 days'));
END $$;
REVOKE ALL ON FUNCTION public.live_show_free_boost_status(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.live_show_free_boost_status(uuid) TO authenticated;

CREATE FUNCTION public.claim_free_live_show_boost(_stream_id uuid) RETURNS public.live_show_free_boosts
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE uid uuid := auth.uid(); cfg public.live_show_boost_settings%ROWTYPE;
  s public.live_streams%ROWTYPE; r public.live_show_free_boosts%ROWTYPE;
  week timestamptz; used integer; ending timestamptz;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in required' USING ERRCODE = '42501'; END IF;
  -- One seller/week lock makes concurrent tabs and retries observe the same allowance.
  week := (date_trunc('week', now() AT TIME ZONE 'America/New_York') AT TIME ZONE 'America/New_York');
  PERFORM pg_advisory_xact_lock(hashtext('live-show-free:' || uid::text || ':' || week::text));
  SELECT * INTO cfg FROM public.live_show_boost_settings WHERE id;
  SELECT * INTO s FROM public.live_streams WHERE id = _stream_id FOR UPDATE;
  IF NOT FOUND OR s.seller_id <> uid THEN RAISE EXCEPTION 'Show unavailable' USING ERRCODE = '42501'; END IF;
  IF s.status <> 'live' OR s.is_private OR s.is_demo THEN RAISE EXCEPTION 'Only your public live show can be boosted'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = uid AND p.seller_status = 'approved') THEN
    RAISE EXCEPTION 'Approved seller status is required'; END IF;
  IF EXISTS (SELECT 1 FROM public.live_show_free_boosts b WHERE b.stream_id = _stream_id AND b.week_start = week) THEN
    RAISE EXCEPTION 'This show already used its free boost for the week'; END IF;
  SELECT count(*) INTO used FROM public.live_show_free_boosts b WHERE b.seller_id = uid AND b.week_start = week;
  IF used >= cfg.allowance_per_week THEN RAISE EXCEPTION 'Your free live-show boost is used for this week'; END IF;
  ending := now() + make_interval(mins => cfg.duration_minutes);
  INSERT INTO public.live_show_free_boosts(stream_id, seller_id, week_start, starts_at, ends_at, duration_minutes)
    VALUES (_stream_id, uid, week, now(), ending, cfg.duration_minutes) RETURNING * INTO r;
  UPDATE public.live_streams SET free_promotion_until = ending WHERE id = _stream_id;
  RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.claim_free_live_show_boost(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_free_live_show_boost(uuid) TO authenticated;

CREATE FUNCTION public.owner_set_live_show_boost_settings(_allowance integer, _duration_minutes integer)
RETURNS public.live_show_boost_settings
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r public.live_show_boost_settings%ROWTYPE;
BEGIN
  IF NOT public.has_role(auth.uid(), 'owner') THEN RAISE EXCEPTION 'Owner access required' USING ERRCODE = '42501'; END IF;
  IF _allowance IS NULL OR _allowance NOT BETWEEN 1 AND 10 OR _duration_minutes IS NULL OR _duration_minutes NOT BETWEEN 5 AND 240 THEN
    RAISE EXCEPTION 'Allowance must be 1–10 and duration must be 5–240 minutes'; END IF;
  UPDATE public.live_show_boost_settings SET allowance_per_week = _allowance,
    duration_minutes = _duration_minutes, updated_at = now(), updated_by = auth.uid() WHERE id RETURNING * INTO r;
  RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.owner_set_live_show_boost_settings(integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_set_live_show_boost_settings(integer, integer) TO authenticated;
