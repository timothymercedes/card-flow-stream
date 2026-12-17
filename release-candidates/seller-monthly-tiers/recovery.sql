-- Production switch-off. Keeps every table and every line. After this the app must run with SELLER_TIERS_ACTIVE = false
-- (the weekly rule, untouched by this package); with it still true, checkout stops rather than charge a wrong fee.
REVOKE EXECUTE ON FUNCTION public.allocate_seller_monthly_commission(uuid, uuid, bigint, timestamptz), public.qualify_seller_month(uuid, timestamptz),
  public.seller_selling_rate(uuid, timestamptz) FROM service_role;
REVOKE EXECUTE ON FUNCTION public.owner_set_seller_custom_rate(uuid, int, timestamptz, timestamptz, text, uuid), public.owner_end_seller_custom_rate(uuid, text) FROM authenticated;
