-- Disposable local schema only. Mirrors existing listing policies and active role semantics.
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('test.uid',true),'')::uuid$$;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
CREATE TYPE public.app_role AS ENUM ('admin','moderator','user','owner','support');
CREATE TABLE public.user_roles(user_id uuid, role public.app_role);
CREATE TABLE public.test_accounts(user_id uuid PRIMARY KEY, suspended boolean DEFAULT false, banned_until timestamptz, deleted_at timestamptz);
CREATE FUNCTION public.has_role(_user_id uuid,_role public.app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
 SELECT EXISTS(SELECT 1 FROM user_roles r JOIN test_accounts a USING(user_id) WHERE r.user_id=_user_id AND r.role=_role AND NOT a.suspended AND a.deleted_at IS NULL AND (a.banned_until IS NULL OR a.banned_until<=now()))
$$;
CREATE TABLE public.listings(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid, channel text DEFAULT 'marketplace', title text, visibility text DEFAULT 'public', expires_at timestamptz DEFAULT now()+interval '30 days', auction_status text DEFAULT 'active', price numeric);
GRANT SELECT,INSERT,UPDATE ON public.listings TO authenticated;
GRANT SELECT ON public.listings TO anon;
GRANT ALL ON public.listings TO service_role;
ALTER TABLE public.listings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Administrators retain listing inspection" ON public.listings FOR SELECT TO authenticated USING (has_role(auth.uid(),'admin') OR has_role(auth.uid(),'owner'));
CREATE POLICY "Owner updates listing" ON public.listings FOR UPDATE USING (auth.uid()=seller_id);
CREATE POLICY "Published listings and owner reads" ON public.listings FOR SELECT USING ((seller_id=auth.uid()) OR ((visibility='public') AND (expires_at>now()) AND auction_status NOT IN ('draft','private','cancelled')));
CREATE POLICY "Sellers create listings" ON public.listings FOR INSERT WITH CHECK (auth.uid()=seller_id);
INSERT INTO public.test_accounts(user_id) SELECT ('00000000-0000-0000-0000-00000000000'||i)::uuid FROM generate_series(1,6) i;
INSERT INTO public.user_roles VALUES
 ('00000000-0000-0000-0000-000000000001','owner'),
 ('00000000-0000-0000-0000-000000000002','admin'),
 ('00000000-0000-0000-0000-000000000003','user'),
 ('00000000-0000-0000-0000-000000000004','moderator'),
 ('00000000-0000-0000-0000-000000000005','support');
CREATE FUNCTION public.test_denied(statement text) RETURNS void LANGUAGE plpgsql AS $$DECLARE affected bigint; BEGIN
 BEGIN
   EXECUTE statement;
   GET DIAGNOSTICS affected = ROW_COUNT;
   IF statement LIKE 'UPDATE %' AND affected=0 THEN RETURN; END IF;
 EXCEPTION WHEN insufficient_privilege THEN RETURN; END;
 RAISE EXCEPTION 'Expected permission denial for %',statement;
END$$;
GRANT EXECUTE ON FUNCTION public.test_denied(text) TO authenticated,anon;
-- Simulates an app definer accidentally trying to bypass RLS.
CREATE FUNCTION public.test_definer_insert() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$INSERT INTO listings(seller_id,channel) VALUES(auth.uid(),'pb_store')$$;
GRANT EXECUTE ON FUNCTION public.test_definer_insert() TO authenticated;