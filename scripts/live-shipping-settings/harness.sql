-- Production-shaped stubs. Throwaway database only.
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true),'')::uuid $$;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
CREATE TABLE public.profiles (id uuid PRIMARY KEY);
CREATE TABLE public.live_streams (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, status text NOT NULL DEFAULT 'live',
  shipping_price numeric DEFAULT 0, shipping_method text, shipping_service_tier text, ended_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT, INSERT, UPDATE ON public.live_streams TO authenticated; GRANT ALL ON public.live_streams TO service_role;
ALTER TABLE public.live_streams ENABLE ROW LEVEL SECURITY;
CREATE POLICY "read" ON public.live_streams FOR SELECT USING (true);
CREATE POLICY "Sellers create streams" ON public.live_streams FOR INSERT TO authenticated WITH CHECK (auth.uid() = seller_id);
CREATE POLICY "Owner updates stream" ON public.live_streams FOR UPDATE TO authenticated USING (auth.uid() = seller_id);
CREATE TABLE public.orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), buyer_id uuid NOT NULL, seller_id uuid NOT NULL, stream_id uuid, listing_id uuid,
  title text, quantity int NOT NULL DEFAULT 1, amount numeric NOT NULL DEFAULT 0, shipping_amount numeric NOT NULL DEFAULT 0, status text NOT NULL DEFAULT 'pending', created_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT, INSERT, UPDATE ON public.orders TO authenticated; GRANT ALL ON public.orders TO service_role;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Order participants view" ON public.orders FOR SELECT USING (auth.uid() = buyer_id OR auth.uid() = seller_id);
CREATE POLICY "Sellers update orders" ON public.orders FOR UPDATE TO authenticated USING (auth.uid() = seller_id);
CREATE FUNCTION public.t(_name text, _ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF _ok IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: %', _name; END IF; RAISE NOTICE 'PASS: %', _name; END $$;
CREATE FUNCTION public.denied(_sql text, _like text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN EXECUTE _sql; RETURN false; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM ILIKE '%' || _like || '%'; END $$;
GRANT EXECUTE ON FUNCTION public.t(text, boolean), public.denied(text, text) TO anon, authenticated, service_role;
INSERT INTO profiles VALUES ('00000000-0000-4000-8000-000000000051'), ('00000000-0000-4000-8000-000000000052'), ('00000000-0000-4000-8000-000000000061');
-- history that exists before the change: an ended show and an order from it
INSERT INTO live_streams (id, seller_id, status, shipping_price, shipping_method, ended_at) VALUES ('30000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000051', 'ended', 4.25, 'Bubble Mailer', now());
INSERT INTO orders (id, buyer_id, seller_id, stream_id, title, amount, shipping_amount) VALUES ('20000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000061', '00000000-0000-4000-8000-000000000051', '30000000-0000-4000-8000-000000000001', 'Old sale', 14.25, 4.25);
