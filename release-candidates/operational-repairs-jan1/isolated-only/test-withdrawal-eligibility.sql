-- ISOLATED TEST COPIES ONLY. Never applied to the app's database, and not part of schema.sql.
-- Lets a sealed test copy request a withdrawal for a seller whose TEST payout account is fully enabled, so the
-- withdrawal steps can be exercised against the mock provider. Production eligibility is not changed anywhere:
-- the app's own is_seller_verified keeps reading only real payout accounts.
DO $guard$
BEGIN
  -- A database that holds a real, enabled payout account or a live payout record is not a test copy.
  IF EXISTS (SELECT 1 FROM public.stripe_accounts WHERE COALESCE(payouts_enabled, false) OR COALESCE(charges_enabled, false)) THEN
    RAISE EXCEPTION 'Refused: this database holds real payout accounts. The test-only withdrawal step is for isolated test copies.';
  END IF;
  IF to_regclass('public.payout_executions') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.payout_executions WHERE environment = 'live') THEN
      RAISE EXCEPTION 'Refused: this database holds live payout records. The test-only withdrawal step is for isolated test copies.';
    END IF;
  END IF;
END $guard$;

CREATE OR REPLACE FUNCTION public.is_seller_verified(_user_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p JOIN public.stripe_accounts sa ON sa.seller_id = p.id
    WHERE p.id = _user_id AND COALESCE(sa.charges_enabled, false) AND COALESCE(sa.payouts_enabled, false) AND COALESCE(sa.details_submitted, false)
  ) OR (
    -- Test payout account: counted only while this database still holds no real enabled payout account.
    NOT EXISTS (SELECT 1 FROM public.stripe_accounts WHERE COALESCE(payouts_enabled, false) OR COALESCE(charges_enabled, false))
    AND EXISTS (
      SELECT 1 FROM public.profiles p JOIN public.stripe_test_accounts ta ON ta.seller_id = p.id
      WHERE p.id = _user_id AND ta.charges_enabled AND ta.payouts_enabled AND ta.details_submitted
    )
  );
$function$;
COMMENT ON FUNCTION public.is_seller_verified(uuid) IS 'TEST COPY VERSION: also accepts a fully enabled test payout account while no real payout account exists here.';
