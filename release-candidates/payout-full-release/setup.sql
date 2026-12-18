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
-- Stand-ins for restrictions.sql: appeals (as live, migration 0099), notices with the live type check, and browser roles.
CREATE TABLE public.restriction_appeals (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL,
  restriction_kind text NOT NULL CONSTRAINT restriction_appeals_restriction_kind_check CHECK (restriction_kind IN ('suspension','account_hold','buyer_restriction','listing_block','other')),
  restriction_ref uuid, message text NOT NULL CHECK (char_length(message) BETWEEN 20 AND 2000), status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','denied')),
  reviewer_id uuid, decision_note text, decided_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT, INSERT ON public.restriction_appeals TO authenticated; ALTER TABLE public.restriction_appeals ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read own appeals" ON public.restriction_appeals FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY "Members file own pending appeals" ON public.restriction_appeals FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND status = 'pending' AND reviewer_id IS NULL AND decision_note IS NULL AND decided_at IS NULL);
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, type text, category text, body text, link text, created_at timestamptz DEFAULT now());
CREATE FUNCTION public.notifications_validate_insert() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF NEW.body IS NULL OR length(NEW.body) = 0 OR length(NEW.body) > 500 THEN RAISE EXCEPTION 'Notification body must be 1..500 chars'; END IF;
  IF NOT (NEW.type = ANY (ARRAY['payment','dispute','system','announcement','warning','support','order'])) THEN RAISE EXCEPTION 'Notification type % is not allowed', NEW.type; END IF;
  IF NEW.link IS NOT NULL AND (length(NEW.link) > 200 OR left(NEW.link, 1) <> '/') THEN RAISE EXCEPTION 'Notification link invalid'; END IF;
  RETURN NEW; END $$;
CREATE TRIGGER trg_notifications_validate BEFORE INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION public.notifications_validate_insert();
CREATE FUNCTION public.notify_user(_user_id uuid, _type text, _category text, _body text, _link text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$ BEGIN
  IF current_setting('test.notices_down', true) = 'yes' THEN RAISE EXCEPTION 'notices are down'; END IF;
  INSERT INTO public.notifications(user_id, type, category, body, link) VALUES (_user_id, _type, _category, _body, _link); END $$;
GRANT USAGE ON SCHEMA auth TO authenticated, anon; ALTER FUNCTION public.has_role(uuid, public.app_role) SECURITY DEFINER;
CREATE FUNCTION t.s(i int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-4000-9000-' || lpad(i::text, 12, '0'))::uuid $$;
-- n paid orders in the last 90 days for seller s(i).
CREATE FUNCTION t.recent(i int, n int) RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.orders(seller_id, title, carrier_delivered_at, payout_eligible_at, seller_payout_amount)
  SELECT t.s(i), 'recent ' || g, now() - interval '5 hours', now() - interval '1 hour', 8.91 FROM generate_series(1, n) g $$;
CREATE FUNCTION t.mark(i int, n int, what text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN
  IF what = 'refund' THEN UPDATE public.orders SET refunded_amount = 5 WHERE id IN (SELECT id FROM public.orders WHERE seller_id = t.s(i) AND COALESCE(refunded_amount,0) = 0 ORDER BY id LIMIT n);
  ELSIF what = 'late' THEN UPDATE public.orders SET is_late_shipment = true WHERE id IN (SELECT id FROM public.orders WHERE seller_id = t.s(i) AND NOT is_late_shipment ORDER BY id LIMIT n);
  ELSE INSERT INTO public.disputes(order_id, lifecycle_status, closed_at) SELECT id, 'closed', now() FROM public.orders WHERE seller_id = t.s(i) ORDER BY id LIMIT n; END IF; END $$;
CREATE FUNCTION t.pct(i int) RETURNS integer LANGUAGE plpgsql AS $$ BEGIN RETURN (public.recalc_seller_trust(t.s(i))).instant_release_pct; END $$;
CREATE FUNCTION t.refused(q text, expect text) RETURNS boolean LANGUAGE plpgsql AS $$ BEGIN
  EXECUTE q; RETURN false; EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '%' || expect || '%' THEN RETURN true; END IF; RAISE EXCEPTION 'expected "%" but got "%"', expect, SQLERRM; END $$;
GRANT USAGE ON SCHEMA t TO authenticated; GRANT ALL ON ALL TABLES IN SCHEMA t TO authenticated; GRANT ALL ON ALL SEQUENCES IN SCHEMA t TO authenticated;
