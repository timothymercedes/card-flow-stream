-- Stand-ins for what the structure snapshot (Dec 5) does not carry, written as they are live today.
CREATE TABLE IF NOT EXISTS public.live_test_accounts (user_id uuid PRIMARY KEY, added_by uuid NOT NULL, added_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS public.live_test_account_events (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, user_id uuid NOT NULL, actor_id uuid NOT NULL, actor_role text NOT NULL,
  action text NOT NULL CHECK (action IN ('added','removed')), created_at timestamptz NOT NULL DEFAULT now());
REVOKE ALL ON public.live_test_accounts, public.live_test_account_events FROM PUBLIC, anon, authenticated;
-- The personal staff code: here a table the test controls says whose code is entered.
CREATE TABLE public.t_code_entered(user_id uuid PRIMARY KEY);
CREATE OR REPLACE FUNCTION public.staff_auth_role(_uid uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT role::text FROM public.user_roles WHERE user_id = _uid AND role::text IN ('owner','admin','moderator','support')
    AND public.has_role(user_id, role)
  ORDER BY array_position(ARRAY['owner','admin','moderator','support'], role::text) LIMIT 1 $$;
CREATE OR REPLACE FUNCTION public.staff_code_unlocked() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT auth.uid() IS NOT NULL AND public.staff_auth_role(auth.uid()) IS NOT NULL AND EXISTS (SELECT 1 FROM public.t_code_entered c WHERE c.user_id = auth.uid()) $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'account_is_deactivated' AND pronamespace = 'public'::regnamespace) THEN
    EXECUTE 'CREATE FUNCTION public.account_is_deactivated(_u uuid) RETURNS boolean LANGUAGE sql STABLE AS ''SELECT false''';
  END IF;
END $$;
CREATE OR REPLACE FUNCTION public.security_actor_active() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (SELECT 1 FROM auth.users u WHERE u.id=auth.uid() AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until <= now())) AND NOT public.is_user_suspended(auth.uid()) AND NOT public.account_is_deactivated(auth.uid()); $$;
CREATE OR REPLACE FUNCTION public.live_test_actor_role() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$ SELECT role::text FROM public.user_roles WHERE user_id=auth.uid() AND role::text IN ('owner','admin') AND public.security_actor_active() AND public.staff_code_unlocked() ORDER BY CASE role::text WHEN 'owner' THEN 0 ELSE 1 END LIMIT 1; $$;
ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS deleted_at timestamptz; ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS banned_until timestamptz;
\i live-admin_set_verification_status.sql
\i live-live_test_account_set.sql

SET session_replication_role = replica;
INSERT INTO auth.users (id, email) VALUES
 ('00000000-0000-4000-8000-00000000000a','owner@x.test'),('a1000000-0000-4000-8000-0000000000a1','admin1@x.test'),('a2000000-0000-4000-8000-0000000000a2','admin2@x.test'),
 ('b0000000-0000-4000-8000-0000000000b0','mod@x.test'),('c0000000-0000-4000-8000-0000000000c0','member@x.test'),('d0000000-0000-4000-8000-0000000000d0','private@x.test'),
 ('e0000000-0000-4000-8000-0000000000e0','applicant@x.test');
INSERT INTO public.profiles (id, username, seller_status, verification_status) VALUES
 ('00000000-0000-4000-8000-00000000000a','owner','none','none'),('a1000000-0000-4000-8000-0000000000a1','admin1','approved','approved'),('a2000000-0000-4000-8000-0000000000a2','admin2','pending','pending'),
 ('b0000000-0000-4000-8000-0000000000b0','mod','none','none'),('c0000000-0000-4000-8000-0000000000c0','member','none','none'),('d0000000-0000-4000-8000-0000000000d0','private','none','none'),
 ('e0000000-0000-4000-8000-0000000000e0','applicant','pending','pending');
INSERT INTO public.user_roles (user_id, role) VALUES ('00000000-0000-4000-8000-00000000000a','owner'),('a1000000-0000-4000-8000-0000000000a1','admin'),('a2000000-0000-4000-8000-0000000000a2','admin'),('b0000000-0000-4000-8000-0000000000b0','moderator');
INSERT INTO public.live_test_accounts (user_id, added_by) VALUES ('00000000-0000-4000-8000-00000000000a','00000000-0000-4000-8000-00000000000a'),('a1000000-0000-4000-8000-0000000000a1','00000000-0000-4000-8000-00000000000a');
-- Unpaid orders: admin1 buying from the owner (0001-0006), admin2 buying from the owner (0011), a member's order (0021).
INSERT INTO public.orders (id, buyer_id, seller_id, title, amount, ship_name, ship_address, ship_city, ship_zip, status, payment_status)
SELECT ('0d000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, CASE WHEN n = 11 THEN 'a2000000-0000-4000-8000-0000000000a2' WHEN n = 21 THEN 'c0000000-0000-4000-8000-0000000000c0' ELSE 'a1000000-0000-4000-8000-0000000000a1' END::uuid,
  '00000000-0000-4000-8000-00000000000a', 'Rehearsal item', 20, 'T', '1 Main', 'NYC', '10001', 'pending', 'awaiting_payment' FROM unnest(ARRAY[1,2,3,4,5,6,11,21]) n;
SET session_replication_role = DEFAULT;
