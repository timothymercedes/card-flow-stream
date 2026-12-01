-- PREPARED, NOT APPLIED. Needs owner approval before it is added to the shared database.
-- One row per buyer refund that waits on, or has finished, taking back a seller's share.
CREATE TABLE public.refund_recovery_cases (
  case_key text PRIMARY KEY CHECK (case_key ~ '^[A-Za-z0-9_-]{8,80}$'),
  environment text NOT NULL CHECK (environment IN ('sandbox','live')),
  order_id uuid NOT NULL,
  seller_id uuid NOT NULL,
  status text NOT NULL CHECK (status IN ('refunded','refund_pending','pending_seller_recovery')),
  refund_cents bigint NOT NULL CHECK (refund_cents >= 0),
  reversed_cents bigint NOT NULL DEFAULT 0 CHECK (reversed_cents >= 0),
  seller_debt_cents bigint NOT NULL DEFAULT 0 CHECK (seller_debt_cents >= 0),
  seller_negative_balance_cents bigint NOT NULL DEFAULT 0 CHECK (seller_negative_balance_cents >= 0),
  keep_review boolean NOT NULL DEFAULT false,
  needs_admin_review boolean NOT NULL DEFAULT false,
  review_reason text,
  stripe_refund_id text UNIQUE,
  events jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- A case is "refunded" only with Stripe's refund on record and nothing still owed for it.
  CONSTRAINT refunded_needs_refund CHECK (status <> 'refunded' OR (stripe_refund_id IS NOT NULL AND seller_debt_cents = 0)),
  -- A buyer refund waiting on the seller is always visible to staff.
  CONSTRAINT waiting_is_flagged CHECK (status <> 'pending_seller_recovery' OR (needs_admin_review AND stripe_refund_id IS NULL))
);
CREATE INDEX refund_recovery_cases_review_idx ON public.refund_recovery_cases (needs_admin_review) WHERE needs_admin_review;
CREATE INDEX refund_recovery_cases_seller_idx ON public.refund_recovery_cases (seller_id);

REVOKE ALL ON public.refund_recovery_cases FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.refund_recovery_cases TO authenticated;
GRANT ALL ON public.refund_recovery_cases TO service_role;
ALTER TABLE public.refund_recovery_cases ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Staff read refund recovery cases" ON public.refund_recovery_cases FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'owner'));

-- A case stays with its order, seller and environment, and a finished refund is final.
CREATE FUNCTION public.refund_recovery_cases_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.case_key <> OLD.case_key OR NEW.order_id <> OLD.order_id OR NEW.seller_id <> OLD.seller_id OR NEW.environment <> OLD.environment THEN
    RAISE EXCEPTION 'refund case identity cannot change';
  END IF;
  IF OLD.status = 'refunded' AND (NEW.status <> 'refunded' OR NEW.stripe_refund_id IS DISTINCT FROM OLD.stripe_refund_id OR NEW.refund_cents <> OLD.refund_cents) THEN
    RAISE EXCEPTION 'a completed refund cannot be changed';
  END IF;
  IF NEW.reversed_cents < OLD.reversed_cents THEN RAISE EXCEPTION 'reversed amount cannot go down'; END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER refund_recovery_cases_guard BEFORE UPDATE ON public.refund_recovery_cases FOR EACH ROW EXECUTE FUNCTION public.refund_recovery_cases_guard();
