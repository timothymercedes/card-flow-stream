DROP POLICY IF EXISTS "signed-in users read boost settings" ON public.listing_boost_settings;
CREATE POLICY "Listing owners and staff read boost settings" ON public.listing_boost_settings FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.listings l WHERE l.seller_id = auth.uid()) OR public.is_staff_viewer());

CREATE OR REPLACE FUNCTION public.public_boost_feed_percent()
 RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$ SELECT feed_percent::integer FROM public.listing_boost_settings ORDER BY updated_at DESC NULLS LAST LIMIT 1 $$;
REVOKE EXECUTE ON FUNCTION public.public_boost_feed_percent() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_boost_feed_percent() TO anon, authenticated, service_role;