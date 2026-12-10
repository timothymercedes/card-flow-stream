DROP POLICY "Signed-in members read live-show boost allowance" ON public.live_show_boost_settings;
CREATE POLICY "Signed-in members read live-show boost allowance" ON public.live_show_boost_settings
  FOR SELECT TO authenticated USING ((select auth.uid()) IS NOT NULL);
DROP POLICY "Seller and Owner read free show boost history" ON public.live_show_free_boosts;
CREATE POLICY "Seller and Owner read free show boost history" ON public.live_show_free_boosts
  FOR SELECT TO authenticated USING (seller_id = (select auth.uid()) OR (select public.has_role((select auth.uid()), 'owner')));