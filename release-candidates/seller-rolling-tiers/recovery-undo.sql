GRANT EXECUTE ON FUNCTION public.allocate_seller_tier_commission(uuid, uuid, bigint, timestamptz), public.seller_tier_refresh(uuid, timestamptz),
  public.seller_selling_rate(uuid, timestamptz), public.seller_tier_review_due(timestamptz, int), public.claim_seller_tier_notice(uuid, text, text), public.intro_promo_rate_bps(uuid, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.staff_remove_seller_qualification(uuid, uuid[], text, uuid), public.owner_set_seller_custom_rate(uuid, int, timestamptz, timestamptz, text, uuid),
  public.owner_end_seller_custom_rate(uuid, text) TO authenticated;
ALTER TABLE public.promotion_enrollments ALTER COLUMN rate_bps SET DEFAULT 500;
