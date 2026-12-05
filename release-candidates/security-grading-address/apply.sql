-- CANDIDATE, NOT APPLIED. Needs the owner's explicit approval (shared live database).
-- Safe to run twice. Undo with rollback.sql.

-- ===== 1. Graded certificates: only the server writes, and ownership can never move =====
-- Live state read Dec 5 2026: anon and authenticated held SELECT/INSERT/UPDATE/DELETE and the table had 0 rows.
REVOKE ALL ON public.graded_cards FROM anon;
REVOKE INSERT, UPDATE ON public.graded_cards FROM authenticated;
DROP POLICY IF EXISTS "graded cards owner insert" ON public.graded_cards;
DROP POLICY IF EXISTS "graded cards owner update" ON public.graded_cards;

CREATE OR REPLACE FUNCTION public.graded_cards_ownership_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
  -- Applies to every caller, the server included: there is no ownership-transfer process yet,
  -- so a registered certificate keeps its owner until one is separately approved.
  IF TG_OP = 'UPDATE' AND (NEW.user_id IS DISTINCT FROM OLD.user_id
      OR NEW.grader IS DISTINCT FROM OLD.grader OR NEW.cert_number IS DISTINCT FROM OLD.cert_number) THEN
    RAISE EXCEPTION 'A registered certificate cannot be reassigned' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.vault_cards c WHERE c.id = NEW.vault_card_id AND c.user_id = NEW.user_id) THEN
    RAISE EXCEPTION 'A certificate can only be attached to its owner''s own card' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.graded_cards_ownership_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS graded_cards_ownership_guard ON public.graded_cards;
CREATE TRIGGER graded_cards_ownership_guard BEFORE INSERT OR UPDATE ON public.graded_cards
  FOR EACH ROW EXECUTE FUNCTION public.graded_cards_ownership_guard();

-- ===== 2. Orders: the buyer's street address leaves the order once it is cancelled or refunded =====
-- Sellers keep the full address while an order can still be fulfilled. Afterwards the name, street,
-- city and postal code move to a record only the owner, admins and that buyer can read; state and
-- country stay on the order for tax and reporting.
CREATE TABLE IF NOT EXISTS public.order_address_archive (
  order_id uuid PRIMARY KEY REFERENCES public.orders(id) ON DELETE CASCADE,
  buyer_id uuid NOT NULL,
  seller_id uuid NOT NULL,
  ship_name text, ship_address text, ship_city text, ship_zip text,
  reason text NOT NULL,
  archived_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.order_address_archive FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.order_address_archive TO authenticated;
GRANT ALL ON public.order_address_archive TO service_role;
ALTER TABLE public.order_address_archive ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Staff read archived order addresses" ON public.order_address_archive;
CREATE POLICY "Staff read archived order addresses" ON public.order_address_archive FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'owner'::public.app_role) OR public.has_role(auth.uid(), 'admin'::public.app_role));
DROP POLICY IF EXISTS "Buyers read their own archived address" ON public.order_address_archive;
CREATE POLICY "Buyers read their own archived address" ON public.order_address_archive FOR SELECT TO authenticated
  USING (auth.uid() = buyer_id);

CREATE OR REPLACE FUNCTION public.orders_archive_address() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
  IF NOT (NEW.status = 'cancelled' OR NEW.payment_status IN ('cancelled', 'refunded')) THEN RETURN NEW; END IF;
  IF NEW.ship_name IS NULL AND NEW.ship_address IS NULL AND NEW.ship_city IS NULL AND NEW.ship_zip IS NULL THEN RETURN NEW; END IF;
  INSERT INTO public.order_address_archive AS a (order_id, buyer_id, seller_id, ship_name, ship_address, ship_city, ship_zip, reason)
  VALUES (NEW.id, NEW.buyer_id, NEW.seller_id, NEW.ship_name, NEW.ship_address, NEW.ship_city, NEW.ship_zip,
          CASE WHEN NEW.payment_status = 'refunded' THEN 'refunded' ELSE 'cancelled' END)
  ON CONFLICT (order_id) DO UPDATE SET
    ship_name = COALESCE(EXCLUDED.ship_name, a.ship_name), ship_address = COALESCE(EXCLUDED.ship_address, a.ship_address),
    ship_city = COALESCE(EXCLUDED.ship_city, a.ship_city), ship_zip = COALESCE(EXCLUDED.ship_zip, a.ship_zip);
  NEW.ship_name := NULL; NEW.ship_address := NULL; NEW.ship_city := NULL; NEW.ship_zip := NULL;
  RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.orders_archive_address() FROM PUBLIC, anon, authenticated;
-- Named to run after every existing order guard, so those guards still compare the untouched address.
DROP TRIGGER IF EXISTS zzz_orders_archive_address ON public.orders;
CREATE TRIGGER zzz_orders_archive_address BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.orders_archive_address();
