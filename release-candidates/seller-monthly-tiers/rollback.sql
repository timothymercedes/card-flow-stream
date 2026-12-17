-- REHEARSAL ONLY. Refuses to run once any record exists; in production use recovery.sql, which keeps records.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.seller_tier_qualifications) OR EXISTS (SELECT 1 FROM public.seller_custom_rates) OR EXISTS (SELECT 1 FROM public.seller_monthly_fee_allocations) THEN
    RAISE EXCEPTION 'Seller tier records exist. Removal is refused; use recovery.sql, which keeps them.';
  END IF;
END $$;
DROP FUNCTION public.owner_end_seller_custom_rate(uuid, text), public.owner_set_seller_custom_rate(uuid, int, timestamptz, timestamptz, text, uuid),
  public.allocate_seller_monthly_commission(uuid, uuid, bigint, timestamptz), public.seller_selling_rate(uuid, timestamptz), public.qualify_seller_month(uuid, timestamptz),
  public.seller_month_eligible_cents(uuid, timestamptz);
DROP TABLE public.seller_monthly_fee_allocations, public.seller_custom_rates, public.seller_tier_qualifications;
DROP FUNCTION public.seller_tier_history_guard(), public.seller_tier_for(bigint), public.seller_fee_month_start(timestamptz);
