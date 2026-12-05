-- Throwaway database only: live-shaped profiles table (columns copied from the live database Dec 5 2026), roles, own-row update rule and the current live guard.
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth; GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TYPE public.app_role AS ENUM ('admin','moderator','user','owner','support');
CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$ SELECT EXISTS (SELECT 1 FROM user_roles WHERE user_id = _user_id AND role = _role) $$;
REVOKE ALL ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC; GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;
\i profiles_table.sql
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY; ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner reads own profile" ON public.profiles FOR SELECT USING (auth.uid() = id);
CREATE POLICY "Users can update own profile" ON public.profiles FOR UPDATE USING (auth.uid() = id);
CREATE POLICY "Admins update profiles" ON public.profiles FOR UPDATE USING (has_role(auth.uid(),'admin') OR has_role(auth.uid(),'owner'));
CREATE POLICY "Admins read profiles" ON public.profiles FOR SELECT USING (has_role(auth.uid(),'admin') OR has_role(auth.uid(),'owner'));
GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated; GRANT ALL ON public.profiles TO service_role;
\i rollback.sql
CREATE TRIGGER profiles_prevent_privilege_escalation BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION prevent_profile_privilege_escalation();
-- A stand-in for the app's approved database actions (owned by the database owner, like request_verification / bump_login_streak).
CREATE FUNCTION public.trusted_action(_uid uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$ UPDATE profiles SET seller_status='pending', verification_status='pending', current_streak=coalesce(current_streak,0)+1 WHERE id=_uid $$;
GRANT EXECUTE ON FUNCTION public.trusted_action(uuid) TO authenticated;
INSERT INTO public.profiles (id, username, seller_status, verification_status, balance_cents, payout_hold, risk_flag, unpaid_strikes, public_id, selling_restricted_until) VALUES
 ('00000000-0000-0000-0000-0000000000c1','member','none','none',0,true,true,2,'PUB1', now() + interval '7 days'),
 ('00000000-0000-0000-0000-0000000000c2','other','none','none',0,false,false,0,'PUB2',null),
 ('00000000-0000-0000-0000-0000000000c3','admin','none','none',0,false,false,0,'PUB3',null);
INSERT INTO public.user_roles VALUES ('00000000-0000-0000-0000-0000000000c3','admin');
CREATE FUNCTION as_user(_id uuid) RETURNS void LANGUAGE plpgsql AS $$ BEGIN PERFORM set_config('request.jwt.claim.sub', _id::text, false); PERFORM set_config('role', 'authenticated', false); END $$;
CREATE FUNCTION as_service() RETURNS void LANGUAGE plpgsql AS $$ BEGIN PERFORM set_config('request.jwt.claim.sub', '', false); PERFORM set_config('role', 'service_role', false); END $$;
CREATE FUNCTION as_admin() RETURNS void LANGUAGE plpgsql AS $$ BEGIN PERFORM set_config('role', 'none', false); PERFORM set_config('request.jwt.claim.sub', '', false); END $$;
CREATE FUNCTION expect(_cond boolean, _label text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF _cond IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: %', _label; END IF; RAISE NOTICE 'PASS: %', _label; END $$;
CREATE FUNCTION peek(_id uuid) RETURNS public.profiles LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$ SELECT * FROM profiles WHERE id=_id $$;
GRANT EXECUTE ON FUNCTION as_user(uuid), as_service(), as_admin(), expect(boolean,text), peek(uuid) TO PUBLIC;
