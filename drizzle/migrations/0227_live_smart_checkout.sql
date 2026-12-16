-- Live Smart Checkout (Owner, Dec 8 and Dec 12 2026). Off until live_checkout_settings.enabled is true.
-- Per buyer per show: informed consent, one or more card authorizations ("batches"), one row per won item.
-- Only the server writes here; a buyer reads their own rows; a host reads nothing here directly.
CREATE TABLE IF NOT EXISTS public.live_checkout_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  enabled boolean NOT NULL DEFAULT false,
  increment_requestable boolean,            -- what the payment provider last answered for this account; null = not asked yet
  increment_checked_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.live_checkout_settings (id) VALUES (true) ON CONFLICT DO NOTHING;
ALTER TABLE public.live_checkout_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY live_checkout_settings_read ON public.live_checkout_settings FOR SELECT TO authenticated, anon USING (true);
GRANT SELECT ON public.live_checkout_settings TO authenticated, anon;

CREATE TABLE IF NOT EXISTS public.live_checkout_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  stream_id uuid NOT NULL REFERENCES public.live_streams(id) ON DELETE RESTRICT,
  buyer_id uuid NOT NULL,
  seller_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','settling','settled')),
  consent_at timestamptz NOT NULL DEFAULT now(),
  consent_text text NOT NULL,
  payment_method_row uuid NOT NULL,
  card_funding text,
  claim_token uuid, claim_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), settled_at timestamptz,
  UNIQUE (stream_id, buyer_id)
);
CREATE TABLE IF NOT EXISTS public.live_checkout_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES public.live_checkout_sessions(id) ON DELETE RESTRICT,
  stripe_payment_intent_id text UNIQUE,
  stripe_payment_method_id text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','capturing','captured','released','expired')),
  authorized_cents integer NOT NULL CHECK (authorized_cents >= 0),
  capture_cents integer CHECK (capture_cents >= 0),
  captured_cents integer CHECK (captured_cents >= 0),
  supports_increment boolean NOT NULL DEFAULT false,
  capture_before timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (captured_cents IS NULL OR captured_cents <= authorized_cents)
);
CREATE TABLE IF NOT EXISTS public.live_checkout_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES public.live_checkout_sessions(id) ON DELETE RESTRICT,
  batch_id uuid REFERENCES public.live_checkout_batches(id) ON DELETE RESTRICT,
  order_id uuid NOT NULL UNIQUE,
  title text,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','authorized','declined','captured','excluded','released')),
  item_cents integer NOT NULL DEFAULT 0, shipping_cents integer NOT NULL DEFAULT 0, tax_cents integer NOT NULL DEFAULT 0,
  processing_cents integer NOT NULL DEFAULT 0, total_cents integer NOT NULL DEFAULT 0,
  final_shipping_cents integer, final_tax_cents integer, final_processing_cents integer, final_total_cents integer,
  commission_cents integer NOT NULL DEFAULT 0, seller_processing_cents integer NOT NULL DEFAULT 0, company_processing_cents integer NOT NULL DEFAULT 0,
  attempts integer NOT NULL DEFAULT 0, failure_message text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS live_checkout_items_session ON public.live_checkout_items(session_id);
CREATE INDEX IF NOT EXISTS live_checkout_batches_session ON public.live_checkout_batches(session_id);
CREATE TABLE IF NOT EXISTS public.live_checkout_events (
  id bigserial PRIMARY KEY, session_id uuid NOT NULL, batch_id uuid, order_id uuid,
  kind text NOT NULL, amount_cents integer, detail jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.live_checkout_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_checkout_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_checkout_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_checkout_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY live_checkout_sessions_own ON public.live_checkout_sessions FOR SELECT TO authenticated USING (buyer_id = auth.uid());
CREATE POLICY live_checkout_batches_own ON public.live_checkout_batches FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.live_checkout_sessions s WHERE s.id = session_id AND s.buyer_id = auth.uid()));
CREATE POLICY live_checkout_items_own ON public.live_checkout_items FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.live_checkout_sessions s WHERE s.id = session_id AND s.buyer_id = auth.uid()));
GRANT SELECT ON public.live_checkout_sessions, public.live_checkout_batches, public.live_checkout_items TO authenticated;
GRANT ALL ON public.live_checkout_settings, public.live_checkout_sessions, public.live_checkout_batches, public.live_checkout_items, public.live_checkout_events TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.live_checkout_events_id_seq TO service_role;

-- The audit trail cannot be rewritten.
CREATE OR REPLACE FUNCTION public.live_checkout_events_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Live checkout history cannot be changed'; END $$;
CREATE TRIGGER live_checkout_events_immutable BEFORE UPDATE OR DELETE ON public.live_checkout_events
  FOR EACH ROW EXECUTE FUNCTION public.live_checkout_events_immutable();

-- One worker at a time per buyer per show (a short lease, taken and returned by the server).
CREATE OR REPLACE FUNCTION public.live_checkout_claim(_session uuid, _token uuid, _seconds integer DEFAULT 90) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _n integer;
BEGIN
  UPDATE public.live_checkout_sessions SET claim_token = _token, claim_until = now() + make_interval(secs => _seconds)
   WHERE id = _session AND (claim_until IS NULL OR claim_until < now() OR claim_token = _token);
  GET DIAGNOSTICS _n = ROW_COUNT; RETURN _n = 1;
END $$;
CREATE OR REPLACE FUNCTION public.live_checkout_unclaim(_session uuid, _token uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  UPDATE public.live_checkout_sessions SET claim_token = NULL, claim_until = NULL WHERE id = _session AND claim_token = _token;
$$;
REVOKE ALL ON FUNCTION public.live_checkout_claim(uuid, uuid, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.live_checkout_unclaim(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.live_checkout_claim(uuid, uuid, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.live_checkout_unclaim(uuid, uuid) TO service_role;

-- Why a member may not bid in a sale show while Smart Checkout is on: no recorded consent, or a declined win still open.
CREATE OR REPLACE FUNCTION public.live_checkout_bid_refusal(_stream_id uuid, _user_id uuid) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _sid uuid;
BEGIN
  IF NOT COALESCE((SELECT enabled FROM public.live_checkout_settings WHERE id), false) THEN RETURN NULL; END IF;
  SELECT id INTO _sid FROM public.live_checkout_sessions WHERE stream_id = _stream_id AND buyer_id = _user_id;
  IF _sid IS NULL THEN RETURN 'consent'; END IF;
  IF EXISTS (SELECT 1 FROM public.live_checkout_items WHERE session_id = _sid AND state = 'declined') THEN RETURN 'fix_payment'; END IF;
  RETURN NULL;
END $$;
GRANT EXECUTE ON FUNCTION public.live_checkout_bid_refusal(uuid, uuid) TO authenticated, service_role;

-- The existing bid gate (every bid, Buy Now and slot claim already calls it) now also refuses those two cases.
CREATE OR REPLACE FUNCTION public.is_bid_blocked(_stream_id uuid, _user_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.live_bid_blocks
    WHERE stream_id = _stream_id AND user_id = _user_id AND (expires_at IS NULL OR expires_at > now())
  ) OR public.live_checkout_bid_refusal(_stream_id, _user_id) IS NOT NULL;
$$;
