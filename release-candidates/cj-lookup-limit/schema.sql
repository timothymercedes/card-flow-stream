-- CJ lookup limit (Owner decision Dec 16 2026): each staff member may make up to 120 CJ lookups per clock hour.
-- One small record store, read and written only by cj_lookup_take(); nothing existing is changed.
CREATE TABLE IF NOT EXISTS public.cj_lookup_usage (
  user_id uuid NOT NULL,
  hour_start timestamptz NOT NULL,
  used integer NOT NULL DEFAULT 0 CHECK (used >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, hour_start)
);
ALTER TABLE public.cj_lookup_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cj_lookup_usage FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.cj_lookup_usage TO service_role;

-- Counts one lookup for the signed-in Owner or Admin and answers whether it is allowed. The limit lives here, so a
-- caller cannot raise it, and the single conditional write means simultaneous requests cannot pass the limit.
CREATE OR REPLACE FUNCTION public.cj_lookup_take() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  _uid uuid := auth.uid();
  _hour timestamptz := date_trunc('hour', now(), 'UTC');
  _limit CONSTANT integer := 120;
  _used integer;
BEGIN
  IF _uid IS NULL OR NOT (public.has_role(_uid, 'admin'::public.app_role) OR public.has_role(_uid, 'owner'::public.app_role)) THEN
    RAISE EXCEPTION 'Staff access required' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.cj_lookup_usage WHERE user_id = _uid AND hour_start < _hour - interval '30 days';
  INSERT INTO public.cj_lookup_usage AS u (user_id, hour_start, used) VALUES (_uid, _hour, 1)
  ON CONFLICT (user_id, hour_start) DO UPDATE SET used = u.used + 1, updated_at = now() WHERE u.used < _limit
  RETURNING u.used INTO _used;
  IF _used IS NULL THEN
    RETURN jsonb_build_object('allowed', false, 'limit', _limit, 'remaining', 0, 'resets_at', _hour + interval '1 hour');
  END IF;
  RETURN jsonb_build_object('allowed', true, 'limit', _limit, 'remaining', _limit - _used, 'resets_at', _hour + interval '1 hour');
END $$;
REVOKE ALL ON FUNCTION public.cj_lookup_take() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cj_lookup_take() TO authenticated, service_role;
