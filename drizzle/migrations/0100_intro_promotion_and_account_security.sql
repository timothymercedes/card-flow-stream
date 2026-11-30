CREATE TABLE public.promotion_enrollments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  program text NOT NULL DEFAULT 'intro_3pct',
  user_id uuid,
  linked_user_ids uuid[] NOT NULL DEFAULT '{}',
  identity_keys text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'eligible' CHECK (status IN ('eligible','active','completed','expired','revoked')),
  rate_bps integer NOT NULL DEFAULT 300,
  cap_cents bigint NOT NULL DEFAULT 300000,
  used_cents bigint NOT NULL DEFAULT 0 CHECK (used_cents >= 0),
  activated_at timestamptz,
  expires_at timestamptz,
  activated_by uuid,
  created_by uuid,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX promotion_enrollments_user_idx ON public.promotion_enrollments(user_id);
CREATE INDEX promotion_enrollments_keys_idx ON public.promotion_enrollments USING gin(identity_keys);
CREATE INDEX promotion_enrollments_status_idx ON public.promotion_enrollments(status);
GRANT ALL ON public.promotion_enrollments TO service_role;
ALTER TABLE public.promotion_enrollments ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.promotion_enrollments IS 'One row per verified individual/business per program; no FK to accounts so deletion never resets eligibility. Service-role only.';
CREATE TRIGGER promotion_enrollments_updated BEFORE UPDATE ON public.promotion_enrollments FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.promotion_enrollment_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enrollment_id uuid REFERENCES public.promotion_enrollments(id) ON DELETE RESTRICT,
  user_id uuid,
  actor_id uuid,
  action text NOT NULL,
  note text,
  details jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX promotion_enrollment_events_enrollment_idx ON public.promotion_enrollment_events(enrollment_id);
CREATE INDEX promotion_enrollment_events_created_idx ON public.promotion_enrollment_events(created_at DESC);
GRANT SELECT, INSERT ON public.promotion_enrollment_events TO service_role;
ALTER TABLE public.promotion_enrollment_events ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE FUNCTION public.block_promotion_event_mutation() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN RAISE EXCEPTION 'promotion history is append-only'; END $$;
CREATE TRIGGER promotion_enrollment_events_immutable BEFORE UPDATE OR DELETE ON public.promotion_enrollment_events FOR EACH ROW EXECUTE FUNCTION public.block_promotion_event_mutation();

CREATE TABLE public.account_security_signals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  kind text NOT NULL DEFAULT 'session',
  device_hash text,
  ua_hash text,
  ip_hash text,
  network_hash text,
  country text,
  lat double precision,
  lon double precision,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX account_security_signals_user_idx ON public.account_security_signals(user_id, created_at DESC);
CREATE INDEX account_security_signals_device_idx ON public.account_security_signals(device_hash);
CREATE INDEX account_security_signals_network_idx ON public.account_security_signals(network_hash);
GRANT ALL ON public.account_security_signals TO service_role;
ALTER TABLE public.account_security_signals ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.account_security_signals IS 'Hashed, peppered device/network signals only; no raw IP, IMEI or serials. Retained 180 days (purge_old_security_signals).';

CREATE TABLE public.account_link_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_a uuid NOT NULL,
  user_b uuid NOT NULL,
  reasons text[] NOT NULL DEFAULT '{}',
  score integer NOT NULL DEFAULT 0,
  context text NOT NULL DEFAULT 'account',
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','false_positive','confirmed_duplicate')),
  reviewer_id uuid,
  note text,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_a, user_b, context)
);
CREATE INDEX account_link_reviews_status_idx ON public.account_link_reviews(status, created_at DESC);
GRANT ALL ON public.account_link_reviews TO service_role;
ALTER TABLE public.account_link_reviews ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.security_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid,
  event text NOT NULL,
  risk_level text NOT NULL DEFAULT 'low' CHECK (risk_level IN ('low','medium','high','critical')),
  details jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved')),
  resolved_by uuid,
  resolution_note text,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX security_events_status_idx ON public.security_events(status, created_at DESC);
CREATE INDEX security_events_user_idx ON public.security_events(user_id);
GRANT ALL ON public.security_events TO service_role;
ALTER TABLE public.security_events ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.purge_old_security_signals() RETURNS integer LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH d AS (DELETE FROM public.account_security_signals WHERE created_at < now() - interval '180 days' RETURNING 1) SELECT count(*)::int FROM d;
$$;
REVOKE ALL ON FUNCTION public.purge_old_security_signals() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_old_security_signals() TO service_role;