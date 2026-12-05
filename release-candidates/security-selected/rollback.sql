-- Restores the rules exactly as read from the live database on Dec 5 2026.
DROP TRIGGER IF EXISTS a0_listings_require_approved_seller ON public.listings;
DROP FUNCTION IF EXISTS public.listings_require_approved_seller();
DROP POLICY IF EXISTS "cwheel slots owner insert" ON public.collection_wheel_slots;
DROP POLICY IF EXISTS "cwheel slots owner update" ON public.collection_wheel_slots;
DROP POLICY IF EXISTS "cwheel slots owner delete" ON public.collection_wheel_slots;
DROP POLICY IF EXISTS "cwheel slots admin insert" ON public.collection_wheel_slots;
DROP POLICY IF EXISTS "cwheel slots admin update" ON public.collection_wheel_slots;
DROP POLICY IF EXISTS "cwheel slots admin delete" ON public.collection_wheel_slots;
CREATE POLICY "cwheel slots admin insert" ON public.collection_wheel_slots FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "cwheel slots admin update" ON public.collection_wheel_slots FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "cwheel slots admin delete" ON public.collection_wheel_slots FOR DELETE TO authenticated USING (public.has_role(auth.uid(), 'admin'));
DROP POLICY IF EXISTS "Bazaar admins read pricing" ON public.bazaar_pricing_rules;
DROP POLICY IF EXISTS "Owner inserts pricing" ON public.bazaar_pricing_rules;
DROP POLICY IF EXISTS "Owner updates pricing" ON public.bazaar_pricing_rules;
DROP POLICY IF EXISTS "Owner deletes pricing" ON public.bazaar_pricing_rules;
DROP POLICY IF EXISTS "Bazaar admins manage pricing" ON public.bazaar_pricing_rules;
CREATE POLICY "Bazaar admins manage pricing" ON public.bazaar_pricing_rules FOR ALL TO authenticated USING (public.is_bazaar_admin(auth.uid())) WITH CHECK (public.is_bazaar_admin(auth.uid()));
