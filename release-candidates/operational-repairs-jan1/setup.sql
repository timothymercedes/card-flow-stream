-- Rehearsal-only stand-ins for live structure the snapshot does not carry (copied from the live column lists).
DO $$ BEGIN
  IF to_regprocedure('public.seller_tier_for(bigint)') IS NULL THEN
    CREATE FUNCTION public.seller_tier_for(_eligible_cents bigint, OUT tier_name text, OUT tier_rate_bps int, OUT tier_rank int)
    LANGUAGE sql IMMUTABLE SET search_path = public AS $f$
      SELECT t.n, t.r, t.k FROM (VALUES ('standard',0::bigint,800,0),('bronze',1500000,700,1),('silver',3500000,600,2),('gold',6500000,500,3),
                                        ('platinum',10000000,450,4),('diamond',15000000,400,5),('elite',20000000,300,6)) AS t(n, m, r, k)
      WHERE t.m <= GREATEST(coalesce(_eligible_cents, 0), 0) ORDER BY t.m DESC LIMIT 1 $f$;
  END IF;
END $$;
CREATE TABLE IF NOT EXISTS public.seller_tier_status (seller_id uuid PRIMARY KEY, tier text NOT NULL, rate_bps int NOT NULL CHECK (rate_bps BETWEEN 300 AND 800),
  earned_at timestamptz NOT NULL, protected_until timestamptz, evaluated_at timestamptz NOT NULL, rolling_cents bigint NOT NULL DEFAULT 0, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS public.seller_custom_rates (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, rate_bps int NOT NULL CHECK (rate_bps BETWEEN 0 AND 800),
  starts_at timestamptz NOT NULL, ends_at timestamptz, reason text NOT NULL, request_id uuid NOT NULL, created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz, revoked_by uuid, revoke_reason text);
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS label_purchase_started_at timestamptz;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS envelope_mailed_at timestamptz;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS company_retail boolean NOT NULL DEFAULT false;
GRANT ALL ON public.seller_tier_status, public.seller_custom_rates TO service_role;
-- The live identity rule on withdrawal requests (the snapshot carries triggers for orders only).
DROP TRIGGER IF EXISTS trg_payout_requires_verification ON public.payout_requests;
CREATE TRIGGER trg_payout_requires_verification BEFORE INSERT ON public.payout_requests FOR EACH ROW EXECUTE FUNCTION public.assert_seller_verified_for_payout();
