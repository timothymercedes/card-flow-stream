-- Saved Live shipping settings: match the access that was tested. Permission change only.
REVOKE ALL ON public.live_shipping_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.live_shipping_settings TO authenticated;
GRANT ALL ON public.live_shipping_settings TO service_role;
