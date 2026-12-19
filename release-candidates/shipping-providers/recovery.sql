-- Production switch-off. Keeps both tables and every history line. The switches freeze at their current values:
-- the app keeps reading them, and the Owner panel answers that changes are unavailable.
revoke execute on function public.set_shipping_provider_enabled(uuid, text, boolean, text) from service_role;
