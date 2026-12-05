-- =============================================================================
-- UNAPPLIED REVIEW CANDIDATE — refund recovery, step 4: repaying a buyer outside
-- Stripe when the original card can no longer be refunded (Dec 5 2026).
-- Layered on stage2c_late_refund_failure.sql. Apply to the shared database ONLY
-- after separate, explicit owner approval. Not in any migrations folder.
--
-- What it adds:
--   * refund_manual_repayments: at most ONE repayment per refund case, for exactly
--     the case's refund amount, accepted only while the case is "refund failed" and
--     marked "must be refunded another way"; recorded by one staff member and
--     confirmed once by a different one; permanent (never deleted or rewritten);
--   * the case guard additionally refuses, once a repayment exists, any change that
--     would let a card refund be re-sent or counted for that case.
-- Because a staff re-send first saves the case as "not manual" and the repayment
-- insert locks the case row, the two can never both succeed for one case.
--
-- NOT touched: orders, payouts, balances, holds, platform revenue, alerts, any
-- existing row. No money moves because of this file.
-- =============================================================================
BEGIN;

DO $preflight$
BEGIN
  IF to_regclass('public.refund_recovery_alerts') IS NULL THEN
    RAISE EXCEPTION 'preflight: apply stage2c_late_refund_failure.sql first';
  END IF;
  IF to_regclass('public.refund_manual_repayments') IS NOT NULL THEN
    RAISE EXCEPTION 'preflight: manual repayment step already applied';
  END IF;
END
$preflight$;

CREATE TABLE public.refund_manual_repayments (
  case_key text PRIMARY KEY REFERENCES public.refund_recovery_cases(case_key) ON DELETE RESTRICT,
  environment text NOT NULL CHECK (environment IN ('sandbox','live')),
  order_id uuid NOT NULL,
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  method text NOT NULL CHECK (method IN ('bank_transfer','check','payment_app','other')),
  reference text NOT NULL CHECK (length(btrim(reference)) BETWEEN 4 AND 120 AND regexp_replace(reference, '[\s-]', '', 'g') !~ '\d{13,19}'),
  sent_on date NOT NULL,
  note text CHECK (note IS NULL OR length(note) <= 500),
  recorded_by uuid NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  confirmed_by uuid,
  confirmed_at timestamptz,
  CONSTRAINT confirmed_together CHECK ((confirmed_at IS NULL) = (confirmed_by IS NULL)),
  CONSTRAINT confirmed_by_another CHECK (confirmed_by IS NULL OR confirmed_by <> recorded_by),
  CONSTRAINT not_sent_in_future CHECK (sent_on <= (recorded_at AT TIME ZONE 'UTC')::date + 1)
);

REVOKE ALL ON public.refund_manual_repayments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.refund_manual_repayments TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.refund_manual_repayments TO service_role;
ALTER TABLE public.refund_manual_repayments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Staff read manual repayments" ON public.refund_manual_repayments FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'owner'));

CREATE FUNCTION public.refund_manual_repayments_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE c public.refund_recovery_cases%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'manual repayments are permanent records' USING ERRCODE = '42501'; END IF;
  IF TG_OP = 'INSERT' THEN
    -- Lock the case: a staff re-send that is saving the same case waits here, then one of the two is refused.
    SELECT * INTO c FROM public.refund_recovery_cases WHERE case_key = NEW.case_key FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'unknown refund case'; END IF;
    IF c.status <> 'refund_failed' OR NOT c.manual_refund_required THEN
      RAISE EXCEPTION 'this refund is not waiting to be repaid another way' USING ERRCODE = '42501';
    END IF;
    IF NEW.environment <> c.environment OR NEW.order_id <> c.order_id THEN RAISE EXCEPTION 'repayment does not match its refund case'; END IF;
    IF NEW.amount_cents <> c.refund_cents THEN RAISE EXCEPTION 'repayment must equal the amount owed (% cents)', c.refund_cents; END IF;
    IF NEW.confirmed_by IS NOT NULL THEN RAISE EXCEPTION 'a repayment is confirmed in a second step'; END IF;
    RETURN NEW;
  END IF;
  IF NEW.case_key <> OLD.case_key OR NEW.environment <> OLD.environment OR NEW.order_id <> OLD.order_id OR NEW.amount_cents <> OLD.amount_cents
     OR NEW.method <> OLD.method OR NEW.reference <> OLD.reference OR NEW.sent_on <> OLD.sent_on OR NEW.note IS DISTINCT FROM OLD.note
     OR NEW.recorded_by <> OLD.recorded_by OR NEW.recorded_at <> OLD.recorded_at THEN
    RAISE EXCEPTION 'a manual repayment cannot be rewritten' USING ERRCODE = '42501';
  END IF;
  IF OLD.confirmed_by IS NOT NULL AND (NEW.confirmed_by IS DISTINCT FROM OLD.confirmed_by OR NEW.confirmed_at IS DISTINCT FROM OLD.confirmed_at) THEN
    RAISE EXCEPTION 'a manual repayment is confirmed once' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER refund_manual_repayments_guard BEFORE INSERT OR UPDATE OR DELETE ON public.refund_manual_repayments
  FOR EACH ROW EXECUTE FUNCTION public.refund_manual_repayments_guard();

-- Once repaid another way, the case can no longer be re-sent, re-counted or changed in amount.
CREATE FUNCTION public.refund_recovery_cases_repaid_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.refund_manual_repayments r WHERE r.case_key = OLD.case_key) THEN
    IF NEW.status <> 'refund_failed' OR NOT NEW.manual_refund_required OR NEW.stripe_refund_id IS DISTINCT FROM OLD.stripe_refund_id
       OR NEW.refund_cents <> OLD.refund_cents OR NEW.refund_attempts <> OLD.refund_attempts THEN
      RAISE EXCEPTION 'this buyer was repaid another way; no card refund may be sent or counted for the case' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER refund_recovery_cases_repaid_guard BEFORE UPDATE ON public.refund_recovery_cases
  FOR EACH ROW EXECUTE FUNCTION public.refund_recovery_cases_repaid_guard();

COMMIT;
