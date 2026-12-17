GRANT EXECUTE ON FUNCTION public.allocate_seller_monthly_commission(uuid, uuid, bigint, timestamptz), public.qualify_seller_month(uuid, timestamptz),
  public.seller_selling_rate(uuid, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.owner_set_seller_custom_rate(uuid, int, timestamptz, timestamptz, text, uuid), public.owner_end_seller_custom_rate(uuid, text) TO authenticated;
