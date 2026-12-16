-- The Live Smart Checkout switch is read only by server code and by live_checkout_bid_refusal (SECURITY DEFINER).
-- No browser reads it, so the open read rule and browser grants are removed. To restore: re-create the policy and grant as in 0227.
DROP POLICY IF EXISTS live_checkout_settings_read ON public.live_checkout_settings;
REVOKE ALL ON public.live_checkout_settings FROM PUBLIC, anon, authenticated;