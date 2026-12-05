-- Throwaway stubs shaped from read-only live metadata (Dec 5 2026). Never run against the shared database.
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true),'')::uuid $$;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
CREATE TYPE public.app_role AS ENUM ('admin','moderator','user','owner','support');
CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
  $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role) $$;
CREATE FUNCTION public.set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at := now(); RETURN NEW; END $$;
CREATE TABLE public.vault_cards (id uuid PRIMARY KEY, user_id uuid NOT NULL);
GRANT ALL ON public.vault_cards TO service_role;
-- graded_cards: live columns, constraints, grants and policies.
CREATE TABLE public.graded_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), vault_card_id uuid NOT NULL REFERENCES public.vault_cards(id) ON DELETE CASCADE,
  user_id uuid NOT NULL, grader text NOT NULL, cert_number text NOT NULL, grade text, pop_data jsonb NOT NULL DEFAULT '{}',
  slab_image_url text, verified_at timestamptz, raw jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(), CONSTRAINT graded_cards_grader_cert_number_key UNIQUE (grader, cert_number));
CREATE TRIGGER trg_graded_cards_updated_at BEFORE UPDATE ON public.graded_cards FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
GRANT SELECT, INSERT, UPDATE, DELETE ON public.graded_cards TO anon, authenticated; GRANT ALL ON public.graded_cards TO service_role;
ALTER TABLE public.graded_cards ENABLE ROW LEVEL SECURITY;
CREATE POLICY "graded cards owner delete" ON public.graded_cards FOR DELETE USING ((auth.uid() = user_id) OR has_role(auth.uid(), 'admin') OR has_role(auth.uid(), 'owner'));
CREATE POLICY "graded cards owner insert" ON public.graded_cards FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "graded cards owner read" ON public.graded_cards FOR SELECT USING ((auth.uid() = user_id) OR has_role(auth.uid(), 'admin') OR has_role(auth.uid(), 'owner'));
CREATE POLICY "graded cards owner update" ON public.graded_cards FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
-- orders: only the columns this change touches, the live read rule, and the live seller address guard
-- (reduced to its address check) under its live trigger name, to prove trigger order.
CREATE TABLE public.orders (
  id uuid PRIMARY KEY, buyer_id uuid NOT NULL, seller_id uuid NOT NULL, status text, payment_status text, tracking_number text,
  ship_name text, ship_address text, ship_city text, ship_state text, ship_zip text, ship_country text);
GRANT SELECT, INSERT, UPDATE ON public.orders TO anon, authenticated; GRANT ALL ON public.orders TO service_role;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Order participants view" ON public.orders FOR SELECT USING ((auth.uid() = buyer_id) OR (auth.uid() = seller_id));
CREATE POLICY "Sellers update orders" ON public.orders FOR UPDATE TO authenticated USING (auth.uid() = seller_id) WITH CHECK (auth.uid() = seller_id);
CREATE FUNCTION public.orders_restrict_client_update() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF current_user <> 'authenticated' THEN RETURN NEW; END IF;
  IF auth.uid() = OLD.seller_id AND (NEW.ship_name IS DISTINCT FROM OLD.ship_name OR NEW.ship_address IS DISTINCT FROM OLD.ship_address
      OR NEW.ship_city IS DISTINCT FROM OLD.ship_city OR NEW.ship_state IS DISTINCT FROM OLD.ship_state
      OR NEW.ship_zip IS DISTINCT FROM OLD.ship_zip OR NEW.ship_country IS DISTINCT FROM OLD.ship_country) THEN
    RAISE EXCEPTION 'Sellers cannot modify the shipping address';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_orders_restrict_client_update BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.orders_restrict_client_update();

