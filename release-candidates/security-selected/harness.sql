-- Throwaway database only: live-shaped roles, rules and the columns these checks touch (read from the live database Dec 5 2026).
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth; GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_setting('role', true) $$;
CREATE TYPE public.app_role AS ENUM ('admin','moderator','user','owner','support');
CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$ SELECT EXISTS (SELECT 1 FROM user_roles WHERE user_id = _user_id AND role = _role) $$;
CREATE FUNCTION public.is_bazaar_admin(_uid uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$ SELECT (auth.uid() IS NULL OR _uid = auth.uid() OR auth.role() = 'service_role') AND (public.has_role(_uid,'admin') OR public.has_role(_uid,'owner')) $$;
CREATE TABLE public.profiles (id uuid PRIMARY KEY, seller_status text);
CREATE TABLE public.listings (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, title text NOT NULL, price numeric, buy_now_price numeric,
  is_auction boolean NOT NULL DEFAULT false, accepts_offers boolean DEFAULT false, listing_type text NOT NULL DEFAULT 'buy_now', auction_status text NOT NULL DEFAULT 'active',
  expires_at timestamptz NOT NULL DEFAULT now() + interval '30 days', visibility text NOT NULL DEFAULT 'public', channel text NOT NULL DEFAULT 'marketplace');
CREATE TABLE public.collection_wheel_slots (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), label text, weight int DEFAULT 1, credits int DEFAULT 0, xp int DEFAULT 0, is_active boolean DEFAULT true);
CREATE TABLE public.bazaar_pricing_rules (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), scope text, markup_percent numeric, min_profit_cents int);
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY; ALTER TABLE public.listings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.collection_wheel_slots ENABLE ROW LEVEL SECURITY; ALTER TABLE public.bazaar_pricing_rules ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.listings, public.collection_wheel_slots, public.bazaar_pricing_rules TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
CREATE POLICY "PB Store admin owner inserts" ON public.listings FOR INSERT TO authenticated WITH CHECK ((channel IS DISTINCT FROM 'pb_store') OR has_role(auth.uid(),'admin') OR has_role(auth.uid(),'owner'));
CREATE POLICY "Sellers create listings" ON public.listings FOR INSERT WITH CHECK (auth.uid() = seller_id);
CREATE POLICY "Published listings and owner reads" ON public.listings FOR SELECT USING (seller_id = auth.uid() OR visibility = 'public');
CREATE POLICY "Owner updates listing" ON public.listings FOR UPDATE USING (auth.uid() = seller_id);
CREATE POLICY "cwheel slots public read active" ON public.collection_wheel_slots FOR SELECT USING (is_active OR has_role(auth.uid(),'admin'));
\i rollback.sql
INSERT INTO public.profiles VALUES ('00000000-0000-0000-0000-0000000000a1','none'), ('00000000-0000-0000-0000-0000000000a2','approved'),
 ('00000000-0000-0000-0000-0000000000a3','none'), ('00000000-0000-0000-0000-0000000000a4','approved');
INSERT INTO public.user_roles VALUES ('00000000-0000-0000-0000-0000000000a3','admin'), ('00000000-0000-0000-0000-0000000000a4','owner'), ('00000000-0000-0000-0000-0000000000a4','admin');
INSERT INTO public.collection_wheel_slots (id, label, credits) VALUES ('00000000-0000-0000-0000-0000000000b1','Common', 10);
INSERT INTO public.bazaar_pricing_rules (id, scope, markup_percent, min_profit_cents) VALUES ('00000000-0000-0000-0000-0000000000b2','default', 15, 300);
CREATE FUNCTION as_user(_id uuid) RETURNS void LANGUAGE plpgsql AS $$ BEGIN PERFORM set_config('request.jwt.claim.sub', _id::text, false); PERFORM set_config('role', 'authenticated', false); END $$;
CREATE FUNCTION as_service() RETURNS void LANGUAGE plpgsql AS $$ BEGIN PERFORM set_config('request.jwt.claim.sub', '', false); PERFORM set_config('role', 'service_role', false); END $$;
CREATE FUNCTION as_admin() RETURNS void LANGUAGE plpgsql AS $$ BEGIN PERFORM set_config('role', 'none', false); PERFORM set_config('request.jwt.claim.sub', '', false); END $$;
CREATE FUNCTION expect(_cond boolean, _label text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF _cond IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: %', _label; END IF; RAISE NOTICE 'PASS: %', _label; END $$;
CREATE FUNCTION tries(_sql text) RETURNS int LANGUAGE plpgsql AS $$ DECLARE n int; BEGIN EXECUTE _sql; GET DIAGNOSTICS n = ROW_COUNT; RETURN n; EXCEPTION WHEN insufficient_privilege THEN RETURN -1; END $$;
CREATE FUNCTION peek(_sql text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER AS $$ DECLARE v text; BEGIN EXECUTE _sql INTO v; RETURN v; END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO PUBLIC;
