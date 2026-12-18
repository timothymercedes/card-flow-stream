-- Stand-ins for the parts of the live database the payout steps read. Rehearsal only.
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;
CREATE SCHEMA auth; CREATE SCHEMA t;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('test.role', true), ''), 'service_role') $$;
CREATE TYPE public.seller_trust_tier AS ENUM ('new','bronze','silver','gold','platinum','diamond');
CREATE TYPE public.app_role AS ENUM ('admin','moderator','user','owner','support');
CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
CREATE FUNCTION public.has_role(_u uuid, _r public.app_role) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _u AND role = _r) $$;
CREATE FUNCTION public.security_actor_active() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE FUNCTION public.staff_code_unlocked() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT coalesce(current_setting('test.unlocked', true), '') = 'yes' $$;
CREATE TABLE public.seller_trust (user_id uuid PRIMARY KEY, completed_deliveries integer NOT NULL DEFAULT 0, tier public.seller_trust_tier NOT NULL DEFAULT 'new',
  instant_release_pct integer NOT NULL DEFAULT 0 CHECK (instant_release_pct BETWEEN 0 AND 100), pending_release_pct integer NOT NULL DEFAULT 100 CHECK (pending_release_pct BETWEEN 0 AND 100),
  manual_override_pct integer CHECK (manual_override_pct IS NULL OR manual_override_pct BETWEEN 0 AND 100), frozen boolean NOT NULL DEFAULT false,
  dispute_rate_30d numeric(5,4) NOT NULL DEFAULT 0, chargeback_rate_30d numeric(5,4) NOT NULL DEFAULT 0, risk_flags jsonb NOT NULL DEFAULT '{}', updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, title text, status text NOT NULL DEFAULT 'delivered', payment_status text NOT NULL DEFAULT 'paid',
  refunded_amount numeric, lost_marked_at timestamptz, first_scan_at timestamptz DEFAULT now(), shipping_status text NOT NULL DEFAULT 'delivered', insurance_status text NOT NULL DEFAULT 'none',
  is_late_shipment boolean NOT NULL DEFAULT false, label_purchased_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), carrier_delivered_at timestamptz, envelope_mailed_at timestamptz,
  payout_eligible_at timestamptz, seller_payout_amount numeric, payout_paid_amount_cents integer, payout_held boolean NOT NULL DEFAULT false, payout_hold_reason text);
CREATE TABLE public.disputes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, lifecycle_status text DEFAULT 'opened', status text, closed_at timestamptz, created_at timestamptz DEFAULT now());
CREATE TABLE public.fraud_flags (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, flag_type text, severity text, auto_action text, details jsonb DEFAULT '{}', resolved_at timestamptz);
CREATE TABLE public.insurance_claims (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, status text, created_at timestamptz DEFAULT now());
CREATE TABLE t.passed (n serial, what text);
CREATE FUNCTION t.m(i int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-4000-8000-00000000000' || i)::uuid $$;
CREATE FUNCTION t.ok(cond boolean, what text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN
  IF cond IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', what; END IF; INSERT INTO t.passed(what) VALUES (what); RAISE NOTICE 'ok  %', what; END $$;
-- One delivered, paid $10.00 order (seller part $8.91) whose 4 hours have passed, plus n more delivered orders.
CREATE FUNCTION t.seller(i int, deliveries int) RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.orders(seller_id, title, carrier_delivered_at, payout_eligible_at, seller_payout_amount)
  SELECT t.m(i), 'order ' || g, now() - interval '5 hours', now() - interval '1 hour', 8.91 FROM generate_series(1, deliveries) g $$;
