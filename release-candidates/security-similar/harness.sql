-- Throwaway database only: live-shaped roles, rules and the columns these checks touch (read from the live database Dec 5 2026).
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth; GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TYPE public.app_role AS ENUM ('admin','moderator','user','owner','support');
CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$ SELECT EXISTS (SELECT 1 FROM user_roles WHERE user_id = _user_id AND role = _role) $$;
CREATE TABLE public.profiles (id uuid PRIMARY KEY, seller_status text);
CREATE TABLE public.live_streams (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, title text NOT NULL, mode text NOT NULL DEFAULT 'auction',
  stream_type text NOT NULL DEFAULT 'auction', status text NOT NULL DEFAULT 'live', is_active boolean DEFAULT true, scheduled_for timestamptz, recurrence text, recurrence_parent_id uuid);
CREATE TABLE public.reward_definitions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), slug text, credits int DEFAULT 0, xp int DEFAULT 0, is_active boolean DEFAULT true);
CREATE TABLE public.listing_boost_settings (id boolean PRIMARY KEY DEFAULT true, free_hours int, custom_cents_per_hour int);
CREATE TABLE public.listings (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid);
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY; ALTER TABLE public.live_streams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reward_definitions ENABLE ROW LEVEL SECURITY; ALTER TABLE public.listing_boost_settings ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.live_streams, public.reward_definitions, public.listing_boost_settings TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
CREATE POLICY "Sellers create streams" ON public.live_streams FOR INSERT WITH CHECK (auth.uid() = seller_id);
CREATE POLICY "Owner reads full stream" ON public.live_streams FOR SELECT USING (auth.uid() = seller_id);
CREATE POLICY "Owner updates stream" ON public.live_streams FOR UPDATE USING (auth.uid() = seller_id);
CREATE POLICY "reward defs public read active" ON public.reward_definitions FOR SELECT USING (is_active OR has_role(auth.uid(),'admin'));
CREATE POLICY "Listing owners and staff read boost settings" ON public.listing_boost_settings FOR SELECT TO authenticated USING (has_role(auth.uid(),'admin') OR has_role(auth.uid(),'owner'));
-- Same shape as the live recurring-show trigger: copies a show for its next date.
CREATE FUNCTION public.spawn_next_recurrence() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NEW.recurrence IS NULL OR NOT (OLD.status = 'scheduled' AND NEW.status IN ('live','ended')) THEN RETURN NEW; END IF;
  INSERT INTO public.live_streams (seller_id, title, stream_type, status, is_active, scheduled_for, recurrence, recurrence_parent_id)
  VALUES (NEW.seller_id, NEW.title, NEW.stream_type, 'scheduled', false, NEW.scheduled_for + interval '7 days', NEW.recurrence, NEW.id);
  RETURN NEW;
END $$;
CREATE TRIGGER trg_spawn_next_recurrence AFTER UPDATE OF status ON public.live_streams FOR EACH ROW EXECUTE FUNCTION spawn_next_recurrence();
\i rollback.sql
INSERT INTO public.profiles VALUES ('00000000-0000-0000-0000-0000000000a1','none'), ('00000000-0000-0000-0000-0000000000a2','approved'),
 ('00000000-0000-0000-0000-0000000000a3','none'), ('00000000-0000-0000-0000-0000000000a4','approved');
INSERT INTO public.user_roles VALUES ('00000000-0000-0000-0000-0000000000a3','admin'), ('00000000-0000-0000-0000-0000000000a4','owner'), ('00000000-0000-0000-0000-0000000000a4','admin');
INSERT INTO public.reward_definitions (id, slug, credits) VALUES ('00000000-0000-0000-0000-0000000000b1','first-sale', 10);
INSERT INTO public.listing_boost_settings (free_hours, custom_cents_per_hour) VALUES (4, 100);
CREATE FUNCTION as_user(_id uuid) RETURNS void LANGUAGE plpgsql AS $$ BEGIN PERFORM set_config('request.jwt.claim.sub', _id::text, false); PERFORM set_config('role', 'authenticated', false); END $$;
CREATE FUNCTION as_service() RETURNS void LANGUAGE plpgsql AS $$ BEGIN PERFORM set_config('request.jwt.claim.sub', '', false); PERFORM set_config('role', 'service_role', false); END $$;
CREATE FUNCTION as_admin() RETURNS void LANGUAGE plpgsql AS $$ BEGIN PERFORM set_config('role', 'none', false); PERFORM set_config('request.jwt.claim.sub', '', false); END $$;
CREATE FUNCTION expect(_cond boolean, _label text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF _cond IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: %', _label; END IF; RAISE NOTICE 'PASS: %', _label; END $$;
CREATE FUNCTION tries(_sql text) RETURNS int LANGUAGE plpgsql AS $$ DECLARE n int; BEGIN EXECUTE _sql; GET DIAGNOSTICS n = ROW_COUNT; RETURN n; EXCEPTION WHEN insufficient_privilege THEN RETURN -1; END $$;
CREATE FUNCTION peek(_sql text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER AS $$ DECLARE v text; BEGIN EXECUTE _sql INTO v; RETURN v; END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO PUBLIC;
