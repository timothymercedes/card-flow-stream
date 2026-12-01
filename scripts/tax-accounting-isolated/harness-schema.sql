-- Production-shaped stubs for what the tax-accounting change touches. Throwaway database only.
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true),'')::uuid $$;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
CREATE TYPE public.app_role AS ENUM ('admin','moderator','user','owner','support');
CREATE TABLE public.user_roles (user_id uuid NOT NULL, role public.app_role NOT NULL);
CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
  $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role) $$;
INSERT INTO public.user_roles VALUES
  ('00000000-0000-4000-8000-0000000000aa', 'owner'),
  ('00000000-0000-4000-8000-0000000000ad', 'admin');
CREATE TYPE public.platform_revenue_kind AS ENUM ('marketplace_commission','intl_processing_fee','tip_fee','promotion',
  'shipping_adjustment_fee','refund_loss','dispute_loss','stripe_processing_fee','adjustment','sales_tax_collected','sales_tax_refund','shipping_margin');
CREATE TYPE public.payout_status AS ENUM ('requested','processing','completed','failed','canceled');
CREATE TABLE public.listings (id uuid PRIMARY KEY, channel text NOT NULL DEFAULT 'marketplace');
CREATE TABLE public.orders (id uuid PRIMARY KEY, listing_id uuid, stream_id uuid, tax_cents integer NOT NULL DEFAULT 0,
  payment_status text NOT NULL DEFAULT 'awaiting_payment');
CREATE TABLE public.platform_revenue (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), created_at timestamptz NOT NULL DEFAULT now(),
  kind public.platform_revenue_kind NOT NULL, amount_cents bigint NOT NULL, currency text NOT NULL DEFAULT 'usd',
  seller_id uuid, buyer_id uuid, order_id uuid, stripe_payment_intent_id text, stripe_charge_id text, stripe_event_id text,
  notes text, meta jsonb NOT NULL DEFAULT '{}');
CREATE TABLE public.platform_payouts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), requested_by uuid NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents > 0), currency text NOT NULL DEFAULT 'usd',
  status public.payout_status NOT NULL DEFAULT 'requested', destination text NOT NULL, stripe_payout_id text, notes text,
  failure_reason text, requested_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.bazaar_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), status text NOT NULL, environment text NOT NULL,
  tax_cents integer NOT NULL DEFAULT 0, paid_at timestamptz);

-- Live definitions of the helpers the change relies on but does not modify.
CREATE OR REPLACE FUNCTION public._assert_owner() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF NOT has_role(auth.uid(), 'owner'::app_role) THEN
    RAISE EXCEPTION 'forbidden: owner role required';
  END IF;
END;
$function$;
