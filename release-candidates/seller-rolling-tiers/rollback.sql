-- REHEARSAL ONLY. Refuses to run once any record exists; in production use recovery.sql, which keeps records.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.seller_tier_status) OR EXISTS (SELECT 1 FROM public.seller_tier_events) OR EXISTS (SELECT 1 FROM public.seller_tier_excluded_orders)
     OR EXISTS (SELECT 1 FROM public.seller_custom_rates) OR EXISTS (SELECT 1 FROM public.seller_fee_allocations) OR EXISTS (SELECT 1 FROM public.seller_tier_notices) THEN
    RAISE EXCEPTION 'Seller tier records exist. Removal is refused; use recovery.sql, which keeps them.';
  END IF;
END $$;
DROP FUNCTION public.intro_promo_rate_bps(uuid, timestamptz), public.owner_end_seller_custom_rate(uuid, text), public.owner_set_seller_custom_rate(uuid, int, timestamptz, timestamptz, text, uuid),
  public.staff_remove_seller_qualification(uuid, uuid[], text, uuid), public.claim_seller_tier_notice(uuid, text, text), public.seller_tier_review_due(timestamptz, int),
  public.allocate_seller_tier_commission(uuid, uuid, bigint, timestamptz), public.seller_selling_rate(uuid, timestamptz), public.seller_tier_refresh(uuid, timestamptz),
  public.seller_tier_state_json(public.seller_tier_status), public.seller_rolling_eligible_cents(uuid, timestamptz);
DROP TABLE public.seller_tier_notices, public.seller_fee_allocations, public.seller_custom_rates, public.seller_tier_excluded_orders, public.seller_tier_events, public.seller_tier_status;
DROP FUNCTION public.seller_tier_history_guard(), public.seller_tier_rank(text), public.seller_tier_for(bigint);
DROP INDEX public.orders_seller_delivered_idx;
ALTER TABLE public.promotion_enrollments ALTER COLUMN rate_bps SET DEFAULT 300;
