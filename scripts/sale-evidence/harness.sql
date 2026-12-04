-- Production-shaped stubs. Throwaway database only.
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true),'')::uuid $$;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
CREATE TABLE public.orders (id uuid PRIMARY KEY, buyer_id uuid NOT NULL, seller_id uuid NOT NULL, stream_id uuid, title text, amount numeric NOT NULL DEFAULT 0,
  shipping_amount numeric NOT NULL DEFAULT 0, tax_cents integer, commission_amount numeric, seller_payout_amount numeric, status text NOT NULL DEFAULT 'pending', payment_status text DEFAULT 'paid',
  shipped_at timestamptz, dropoff_scanned_at timestamptz, label_purchased_at timestamptz, delivered_at timestamptz, carrier_delivered_at timestamptz, buyer_received_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now());
GRANT ALL ON public.orders TO service_role;
CREATE TABLE public.disputes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, stripe_dispute_id text, status text DEFAULT 'open', lifecycle_status text DEFAULT 'opened', closed_at timestamptz);
CREATE TABLE public.moderation_reports (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), subject_type text, subject_ref_id uuid, status text DEFAULT 'open');
CREATE TABLE public.insurance_claims (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, status text DEFAULT 'submitted');
CREATE TABLE public.user_roles (user_id uuid, role text);
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, type text, body text, link text);
CREATE FUNCTION public.is_staff_member(_user_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role IN ('owner','admin','moderator','support')) $$;
CREATE FUNCTION public.t(_name text, _ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF _ok IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: %', _name; END IF; RAISE NOTICE 'PASS: %', _name; END $$;
CREATE FUNCTION public.denied(_sql text, _like text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN EXECUTE _sql; RETURN false; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM ILIKE '%' || _like || '%'; END $$;
CREATE FUNCTION public.as_user(_id text) RETURNS void LANGUAGE sql AS $$ SELECT set_config('test.uid', _id, false) $$;
GRANT EXECUTE ON FUNCTION public.t(text, boolean), public.denied(text, text), public.as_user(text) TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES GRANT EXECUTE ON FUNCTIONS TO PUBLIC;
-- people: sellers 51/52, buyer 61, stranger 62, admins 71/72, owner 73, moderator 74
INSERT INTO user_roles VALUES ('00000000-0000-4000-8000-000000000071','admin'), ('00000000-0000-4000-8000-000000000072','admin'), ('00000000-0000-4000-8000-000000000073','owner'), ('00000000-0000-4000-8000-000000000074','moderator');
-- orders: 01,02 live sales by seller 51; 03 live sale by seller 52; 04 a Marketplace order (no show); 05..09 live sales used for retention
INSERT INTO orders (id, buyer_id, seller_id, stream_id, amount, shipping_amount, tax_cents, commission_amount, seller_payout_amount) VALUES
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000061','00000000-0000-4000-8000-000000000051','30000000-0000-4000-8000-000000000001', 25.80, 0.80, 150, 1.25, 23.75),
 ('10000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000061','00000000-0000-4000-8000-000000000051','30000000-0000-4000-8000-000000000001', 12, 0, 0, 0.6, 11.4),
 ('10000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000061','00000000-0000-4000-8000-000000000052','30000000-0000-4000-8000-000000000002', 9, 0, 0, 0.45, 8.55),
 ('10000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000061','00000000-0000-4000-8000-000000000051', NULL, 40, 0, 0, 2, 38),
 ('10000000-0000-4000-8000-000000000005','00000000-0000-4000-8000-000000000061','00000000-0000-4000-8000-000000000051','30000000-0000-4000-8000-000000000001', 5, 0, 0, 0.25, 4.75),
 ('10000000-0000-4000-8000-000000000006','00000000-0000-4000-8000-000000000061','00000000-0000-4000-8000-000000000051','30000000-0000-4000-8000-000000000001', 5, 0, 0, 0.25, 4.75),
 ('10000000-0000-4000-8000-000000000007','00000000-0000-4000-8000-000000000061','00000000-0000-4000-8000-000000000051','30000000-0000-4000-8000-000000000001', 5, 0, 0, 0.25, 4.75),
 ('10000000-0000-4000-8000-000000000008','00000000-0000-4000-8000-000000000061','00000000-0000-4000-8000-000000000051','30000000-0000-4000-8000-000000000001', 5, 0, 0, 0.25, 4.75),
 ('10000000-0000-4000-8000-000000000009','00000000-0000-4000-8000-000000000061','00000000-0000-4000-8000-000000000051','30000000-0000-4000-8000-000000000001', 5, 0, 0, 0.25, 4.75);
CREATE TABLE public.orders_before AS SELECT * FROM public.orders;
