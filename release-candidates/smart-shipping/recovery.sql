-- Production switch-off. Keeps every profile and every ledger line. Sellers fall back to the built-in package
-- presets and the app shows "saved profiles are not available"; the ledger simply stops receiving lines.
revoke select on public.seller_shipping_profiles from authenticated;
revoke all on public.seller_shipping_profiles from service_role;
revoke insert on public.shipping_ledger from service_role;
