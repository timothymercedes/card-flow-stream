-- Production-shaped stubs for what the shipping margin change touches. Throwaway database only.
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true),'')::uuid $$;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
CREATE TYPE public.app_role AS ENUM ('admin','moderator','user','owner','support');
CREATE TABLE public.user_roles (user_id uuid NOT NULL, role public.app_role NOT NULL);
CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
  $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role) $$;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO anon, authenticated, service_role;
INSERT INTO public.user_roles VALUES ('00000000-0000-4000-8000-0000000000aa','owner'), ('00000000-0000-4000-8000-0000000000ad','admin');
CREATE TYPE public.platform_revenue_kind AS ENUM ('marketplace_commission','intl_processing_fee','tip_fee','promotion',
  'shipping_adjustment_fee','refund_loss','dispute_loss','stripe_processing_fee','adjustment','sales_tax_collected','sales_tax_refund','shipping_margin');
CREATE TYPE public.payout_status AS ENUM ('requested','processing','completed','failed','canceled');
CREATE TYPE public.shipping_status AS ENUM ('pending_shipment','label_created','shipped','in_transit','delivered','delivery_failed','returned','lost_package');
CREATE TABLE public.listings (id uuid PRIMARY KEY, channel text NOT NULL DEFAULT 'marketplace');
-- Same read rules as the shared database: buyer and seller read their whole order row; admins/owner read all.
CREATE TABLE public.orders (id uuid PRIMARY KEY, buyer_id uuid NOT NULL, seller_id uuid NOT NULL, listing_id uuid, stream_id uuid,
  amount numeric NOT NULL DEFAULT 0, shipping_amount numeric NOT NULL DEFAULT 0, refunded_amount numeric,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','shipped','delivered','cancelled')),
  payment_status text NOT NULL DEFAULT 'awaiting_payment', shipping_status public.shipping_status NOT NULL DEFAULT 'pending_shipment',
  shipped_at timestamptz, tracking_number text, carrier text, label_url text,
  label_cost_cents bigint, shipping_margin_cents bigint, created_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.orders TO authenticated; GRANT ALL ON public.orders TO service_role;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Order participants view" ON public.orders FOR SELECT USING (auth.uid() = buyer_id OR auth.uid() = seller_id);
CREATE POLICY "Admins view all orders" ON public.orders FOR SELECT USING (has_role(auth.uid(),'admin') OR has_role(auth.uid(),'owner'));
CREATE POLICY "Sellers update orders" ON public.orders FOR UPDATE TO authenticated USING (auth.uid() = seller_id);
CREATE TABLE public.shipment_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL REFERENCES public.orders(id),
  shipping_status public.shipping_status, source text, message text, raw jsonb, created_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON public.shipment_events TO authenticated; GRANT ALL ON public.shipment_events TO service_role;
ALTER TABLE public.shipment_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Buyers and sellers view own shipment events" ON public.shipment_events FOR SELECT
  USING (EXISTS (SELECT 1 FROM orders o WHERE o.id = shipment_events.order_id AND (o.buyer_id = auth.uid() OR o.seller_id = auth.uid())));
CREATE TABLE public.disputes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, status text, resolved_at timestamptz, closed_at timestamptz);
CREATE TABLE public.order_cancellations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, status text, resolved_at timestamptz);
CREATE TABLE public.financial_integrity_alerts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), created_at timestamptz NOT NULL DEFAULT now(),
  severity text NOT NULL, kind text NOT NULL, order_id uuid, amount_cents bigint, details jsonb NOT NULL DEFAULT '{}', resolved_at timestamptz, resolved_by uuid);
CREATE TABLE public.platform_revenue (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), created_at timestamptz NOT NULL DEFAULT now(),
  kind public.platform_revenue_kind NOT NULL, amount_cents bigint NOT NULL, currency text NOT NULL DEFAULT 'usd',
  seller_id uuid, buyer_id uuid, order_id uuid, stripe_payment_intent_id text, stripe_charge_id text, stripe_event_id text UNIQUE,
  notes text, meta jsonb NOT NULL DEFAULT '{}');
GRANT SELECT ON public.platform_revenue TO authenticated; GRANT ALL ON public.platform_revenue TO service_role;
ALTER TABLE public.platform_revenue ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner read platform revenue" ON public.platform_revenue FOR SELECT USING (has_role(auth.uid(),'owner'));
CREATE FUNCTION public.assert_platform_revenue_traceable() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.kind IN ('shipping_margin','marketplace_commission','intl_processing_fee','stripe_processing_fee','sales_tax_collected','sales_tax_refund')
     AND NEW.order_id IS NULL THEN
    RAISE EXCEPTION 'platform_revenue.% requires order_id', NEW.kind;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_platform_revenue_traceable BEFORE INSERT ON public.platform_revenue FOR EACH ROW EXECUTE FUNCTION assert_platform_revenue_traceable();
CREATE TABLE public.platform_payouts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), requested_by uuid NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents > 0), currency text NOT NULL DEFAULT 'usd',
  status public.payout_status NOT NULL DEFAULT 'requested', destination text NOT NULL, stripe_payout_id text, notes text,
  failure_reason text, requested_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE OR REPLACE FUNCTION public._assert_owner() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF NOT has_role(auth.uid(), 'owner'::app_role) THEN
    RAISE EXCEPTION 'forbidden: owner role required';
  END IF;
END;
$function$;
GRANT EXECUTE ON FUNCTION public._assert_owner() TO anon, authenticated, service_role;
CREATE FUNCTION public.platform_revenue_kind_is_tax(_kind public.platform_revenue_kind) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = public AS
$$ SELECT _kind::text IN ('sales_tax_collected', 'sales_tax_refund') $$;
GRANT EXECUTE ON FUNCTION public.platform_revenue_kind_is_tax(public.platform_revenue_kind) TO authenticated, service_role;

CREATE FUNCTION public.t(_name text, _ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF _ok IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: %', _name; END IF; RAISE NOTICE 'PASS: %', _name; END $$;
CREATE FUNCTION public.denied(_sql text, _like text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN EXECUTE _sql; RETURN false; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM ILIKE '%' || _like || '%'; END $$;
GRANT EXECUTE ON FUNCTION public.t(text, boolean), public.denied(text, text) TO anon, authenticated, service_role;
CREATE FUNCTION public.ledger_fingerprint() RETURNS text LANGUAGE sql AS
  $$ SELECT count(*) || ':' || COALESCE(md5(string_agg(pr::text, '|' ORDER BY id)), '') FROM public.platform_revenue pr $$;
-- margin currently in the earnings ledger for one order
CREATE FUNCTION public.posted(_o uuid) RETURNS bigint LANGUAGE sql AS
  $$ SELECT COALESCE(sum(amount_cents),0)::bigint FROM public.platform_revenue WHERE kind='shipping_margin' AND order_id=_o $$;
CREATE FUNCTION public.entries(_o uuid) RETURNS bigint LANGUAGE sql AS
  $$ SELECT count(*) FROM public.platform_revenue WHERE kind='shipping_margin' AND order_id=_o $$;
GRANT EXECUTE ON FUNCTION public.posted(uuid), public.entries(uuid), public.ledger_fingerprint() TO anon, authenticated, service_role;
-- Seller notifications (same signature as the shared database); the harness only counts them.
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, type text, category text, body text, link text, created_at timestamptz NOT NULL DEFAULT now());
CREATE FUNCTION public.notify_user(_user_id uuid, _type text, _category text, _body text, _link text) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS
$$ INSERT INTO public.notifications(user_id, type, category, body, link) VALUES (_user_id, _type, _category, _body, _link) $$;
GRANT SELECT ON public.notifications TO service_role;
