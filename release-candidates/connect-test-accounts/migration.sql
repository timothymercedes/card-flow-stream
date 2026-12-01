-- Test-mode seller payout accounts. Kept apart from public.stripe_accounts so Stripe TEST
-- accounts can never be read as real payout accounts by checkout, payouts or the live webhook.
CREATE TABLE public.stripe_test_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  stripe_account_id text NOT NULL UNIQUE CHECK (stripe_account_id ~ '^acct_[A-Za-z0-9]+$'),
  charges_enabled boolean NOT NULL DEFAULT false,
  payouts_enabled boolean NOT NULL DEFAULT false,
  details_submitted boolean NOT NULL DEFAULT false,
  transfers_active boolean NOT NULL DEFAULT false,
  onboarding_status text NOT NULL DEFAULT 'incomplete'
    CHECK (onboarding_status IN ('incomplete', 'pending', 'restricted', 'complete')),
  country text,
  default_currency text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- "complete" is impossible unless Stripe enabled everything.
  CONSTRAINT stripe_test_accounts_complete_needs_all CHECK (
    onboarding_status <> 'complete'
    OR (charges_enabled AND payouts_enabled AND details_submitted AND transfers_active)
  )
);

GRANT SELECT ON public.stripe_test_accounts TO authenticated;
GRANT ALL ON public.stripe_test_accounts TO service_role;

ALTER TABLE public.stripe_test_accounts ENABLE ROW LEVEL SECURITY;

-- Sellers can only read their own test account. All writes come from server code.
CREATE POLICY "Sellers read own test payout account"
  ON public.stripe_test_accounts FOR SELECT TO authenticated
  USING (auth.uid() = seller_id);

-- A real payout account id can never be stored as a test account.
CREATE FUNCTION public.stripe_test_accounts_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.stripe_accounts WHERE stripe_account_id = NEW.stripe_account_id) THEN
    RAISE EXCEPTION 'A live payout account cannot be stored as a test account';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.seller_id <> OLD.seller_id OR NEW.stripe_account_id <> OLD.stripe_account_id) THEN
    RAISE EXCEPTION 'A test payout account cannot be moved to another seller or account';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.stripe_test_accounts_guard() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_stripe_test_accounts_guard
  BEFORE INSERT OR UPDATE ON public.stripe_test_accounts
  FOR EACH ROW EXECUTE FUNCTION public.stripe_test_accounts_guard();

-- This database grants broad defaults on new tables; remove them so only the policy-backed read remains.
REVOKE ALL ON public.stripe_test_accounts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.stripe_test_accounts TO authenticated;
GRANT ALL ON public.stripe_test_accounts TO service_role;
