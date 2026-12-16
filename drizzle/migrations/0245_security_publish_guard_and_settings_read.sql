CREATE OR REPLACE FUNCTION public.bazaar_products_publish_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  IF NEW.status = 'published' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'published') THEN
    -- Trusted server jobs (no signed-in member) keep publishing after their own checks.
    IF auth.uid() IS NOT NULL
       AND NOT (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'owner'::public.app_role)) THEN
      RAISE EXCEPTION 'Only the Owner or an Administrator can publish a product. Save it as a draft for review.'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.bazaar_products_publish_guard() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS bazaar_products_publish_guard ON public.bazaar_products;
CREATE TRIGGER bazaar_products_publish_guard
  BEFORE INSERT OR UPDATE OF status ON public.bazaar_products
  FOR EACH ROW EXECUTE FUNCTION public.bazaar_products_publish_guard();

DROP POLICY IF EXISTS "Signed-in members read the group size setting" ON public.chat_group_config;
CREATE POLICY "Staff read the group size setting" ON public.chat_group_config
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'owner'::public.app_role));

DROP POLICY IF EXISTS "Signed-in members read live-show boost allowance" ON public.live_show_boost_settings;
CREATE POLICY "Staff read live-show boost allowance" ON public.live_show_boost_settings
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'owner'::public.app_role));