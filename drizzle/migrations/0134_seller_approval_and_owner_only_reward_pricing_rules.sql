-- Three selected security findings; safe to run twice. Identical to release-candidates/security-selected/apply.sql.
-- 1) Sale listings need an approved seller, enforced in the database (the sell page check alone can be bypassed).
--    Trade-only Vault listings (no price, no auction, no offers) and PB Store posts (own admin/owner rule) are unchanged.
CREATE OR REPLACE FUNCTION public.listings_require_approved_seller() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE caller uuid := auth.uid();
BEGIN
  IF caller IS NULL THEN RETURN NEW; END IF; -- server-side jobs keep working
  IF NEW.channel = 'pb_store' THEN RETURN NEW; END IF;
  IF NEW.listing_type = 'trade' AND NEW.price IS NULL AND NEW.buy_now_price IS NULL
     AND NEW.is_auction IS NOT TRUE AND NEW.accepts_offers IS NOT TRUE THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND NOT (OLD.listing_type = 'trade' AND OLD.price IS NULL AND OLD.buy_now_price IS NULL
     AND OLD.is_auction IS NOT TRUE AND OLD.accepts_offers IS NOT TRUE) AND OLD.channel = NEW.channel THEN
    RETURN NEW; -- already a sale listing: editing or cancelling it is unchanged
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = NEW.seller_id AND p.seller_status = 'approved') THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'Seller approval is required before listing items for sale' USING ERRCODE = '42501';
END $$;
REVOKE ALL ON FUNCTION public.listings_require_approved_seller() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS a0_listings_require_approved_seller ON public.listings;
CREATE TRIGGER a0_listings_require_approved_seller BEFORE INSERT OR UPDATE ON public.listings
  FOR EACH ROW EXECUTE FUNCTION public.listings_require_approved_seller();

-- 2) Wheel reward amounts: only the website owner changes them; administrators keep read access.
DROP POLICY IF EXISTS "cwheel slots admin insert" ON public.collection_wheel_slots;
DROP POLICY IF EXISTS "cwheel slots admin update" ON public.collection_wheel_slots;
DROP POLICY IF EXISTS "cwheel slots admin delete" ON public.collection_wheel_slots;
DROP POLICY IF EXISTS "cwheel slots owner insert" ON public.collection_wheel_slots;
DROP POLICY IF EXISTS "cwheel slots owner update" ON public.collection_wheel_slots;
DROP POLICY IF EXISTS "cwheel slots owner delete" ON public.collection_wheel_slots;
CREATE POLICY "cwheel slots owner insert" ON public.collection_wheel_slots FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(), 'owner'));
CREATE POLICY "cwheel slots owner update" ON public.collection_wheel_slots FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'owner')) WITH CHECK (public.has_role(auth.uid(), 'owner'));
CREATE POLICY "cwheel slots owner delete" ON public.collection_wheel_slots FOR DELETE TO authenticated USING (public.has_role(auth.uid(), 'owner'));

-- 3) Bazaar pricing rules: administrators read, only the website owner changes them.
DROP POLICY IF EXISTS "Bazaar admins manage pricing" ON public.bazaar_pricing_rules;
DROP POLICY IF EXISTS "Bazaar admins read pricing" ON public.bazaar_pricing_rules;
DROP POLICY IF EXISTS "Owner inserts pricing" ON public.bazaar_pricing_rules;
DROP POLICY IF EXISTS "Owner updates pricing" ON public.bazaar_pricing_rules;
DROP POLICY IF EXISTS "Owner deletes pricing" ON public.bazaar_pricing_rules;
CREATE POLICY "Bazaar admins read pricing" ON public.bazaar_pricing_rules FOR SELECT TO authenticated USING (public.is_bazaar_admin(auth.uid()));
CREATE POLICY "Owner inserts pricing" ON public.bazaar_pricing_rules FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(), 'owner'));
CREATE POLICY "Owner updates pricing" ON public.bazaar_pricing_rules FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'owner')) WITH CHECK (public.has_role(auth.uid(), 'owner'));
CREATE POLICY "Owner deletes pricing" ON public.bazaar_pricing_rules FOR DELETE TO authenticated USING (public.has_role(auth.uid(), 'owner'));