-- Rehearsal base additions, on a throwaway local database only: columns the live tables have and the small harness
-- lacks, the default grants the hosted database gives (so a missing REVOKE would show), stand-ins and invented people.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
-- As on the hosted database: the server role is not subject to row rules.
ALTER ROLE service_role BYPASSRLS;
ALTER TABLE public.listings ADD COLUMN IF NOT EXISTS channel text DEFAULT 'marketplace', ADD COLUMN IF NOT EXISTS is_auction boolean DEFAULT false, ADD COLUMN IF NOT EXISTS closed_at timestamptz;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS ship_state text, ADD COLUMN IF NOT EXISTS status text DEFAULT 'pending';
-- The live role check runs with a fixed search path; the small harness copy does not.
ALTER FUNCTION public.has_role(uuid, public.app_role) SET search_path = public;
-- Stand-in for the live personal staff code check (staff_code_unlocked): unlocked means a row here.
CREATE TABLE public.rehearsal_unlocked(user_id uuid PRIMARY KEY);
CREATE FUNCTION public.staff_code_unlocked() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$ SELECT EXISTS (SELECT 1 FROM public.rehearsal_unlocked u WHERE u.user_id = auth.uid()) $$;
-- Stand-in for the live rule that members cannot change their own approval fields (prevent_profile_privilege_escalation).
CREATE FUNCTION public.rehearsal_profile_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN IF current_user IN ('authenticated', 'anon') THEN NEW.id_status := OLD.id_status; END IF; RETURN NEW; END $$;
CREATE TRIGGER rehearsal_profile_guard BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.rehearsal_profile_guard();

CREATE TABLE public.t_results(n serial, name text, ok boolean);
GRANT ALL ON public.t_results, public.t_results_n_seq TO anon, authenticated, service_role;
-- Runs one statement as a role and a signed-in member, and compares the answer (or the refusal) with what is expected.
CREATE FUNCTION public.t(_name text, _role text, _uid text, _sql text, _expect text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE got text;
BEGIN
  PERFORM set_config('test.uid', coalesce(_uid, ''), true);
  EXECUTE format('SET LOCAL ROLE %I', _role);
  BEGIN EXECUTE _sql INTO got; got := coalesce(got, 'null'); EXCEPTION WHEN OTHERS THEN got := 'ERROR: ' || SQLERRM; END;
  RESET ROLE;
  PERFORM set_config('test.uid', '', true);
  INSERT INTO public.t_results(name, ok) VALUES (_name || ' -> ' || left(got, 160), got LIKE _expect);
END $f$;
CREATE FUNCTION public.c(_name text, _sql text, _expect text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE got text;
BEGIN
  BEGIN EXECUTE _sql INTO got; got := coalesce(got, 'null'); EXCEPTION WHEN OTHERS THEN got := 'ERROR: ' || SQLERRM; END;
  INSERT INTO public.t_results(name, ok) VALUES (_name || ' -> ' || left(got, 160), got LIKE _expect);
END $f$;
CREATE FUNCTION public.u(_n int) RETURNS uuid LANGUAGE sql AS $$ SELECT ('00000000-0000-0000-0000-' || lpad(_n::text, 12, '0'))::uuid $$;

-- People: 1 Owner, 2 Admin, 10 seller (ID approved), 11 seller (no ID), 20 buyer (ID approved), 21 buyer (no ID), 22 buyer (no ID).
INSERT INTO public.profiles(id) SELECT public.u(n) FROM unnest(ARRAY[1,2,10,11,20,21,22]) n ON CONFLICT DO NOTHING;
UPDATE public.profiles SET id_status = 'approved' WHERE id IN (public.u(10), public.u(20));
INSERT INTO public.user_roles VALUES (public.u(1), 'owner'), (public.u(2), 'admin');
INSERT INTO public.rehearsal_unlocked VALUES (public.u(1));
INSERT INTO public.listings(id, seller_id, title, price, quantity) VALUES
  (public.u(700), public.u(10), 'Signed jersey', 50, 3), (public.u(701), public.u(10), 'Card binder', 50, 5), (public.u(702), public.u(11), 'Unverified seller item', 50, 1);
SELECT public.pickup_place_save(public.u(10), NULL, 'Shop', '1 Test Plaza', 'Buffalo', 'ny', '14201', 'US', 42.8864, -78.8784, 'Downtown Buffalo, NY');
SELECT public.pickup_place_save(public.u(11), NULL, 'Shop', '9 Other Road', 'Buffalo', 'NY', '14201', 'US', 42.8864, -78.8784, 'Downtown Buffalo, NY');
INSERT INTO public.listing_pickup_options(listing_id, seller_id, mode, place_id)
  SELECT l.id, l.seller_id, 'both', (SELECT p.id FROM public.pickup_places p WHERE p.seller_id = l.seller_id LIMIT 1) FROM public.listings l WHERE l.id IN (public.u(700), public.u(701), public.u(702));
-- The Local Pickup programme itself is switched on for the rehearsal (live: off, and this change does not touch it).
UPDATE public.pickup_protection_settings SET enabled = true;
