-- =============================================================================
-- UNAPPLIED REVIEW CANDIDATE — refund recovery, step 3: refunds that Stripe accepts
-- and later fails (Dec 5 2026). Layered on migration.sql (refund_recovery_cases) in
-- this folder. Apply to the shared database ONLY after separate, explicit owner
-- approval. Not in any migrations folder.
--
-- What it adds:
--   * status 'refund_failed' for a case whose buyer refund Stripe failed after first
--     accepting it (always flagged for staff, never "refunded");
--   * attempt counter, re-read schedule and "must be refunded another way" marker;
--   * refund_recovery_alerts: one permanent staff alert per event, written by the
--     server only, so a repeated check can never alert twice.
-- It replaces the case guard so that the ONLY way out of 'refunded' is into
-- 'refund_failed' for the very same Stripe refund, and the only way to finish a failed
-- case is with a DIFFERENT Stripe refund.
--
-- NOT touched: orders, payouts, balances, holds, platform revenue, any existing row
-- other than refund_recovery_cases (attempt counter backfilled to 1 where a refund exists).
-- =============================================================================
BEGIN;

DO $preflight$
BEGIN
  IF to_regclass('public.refund_recovery_cases') IS NULL THEN
    RAISE EXCEPTION 'preflight: apply refund-reversal-first/migration.sql first';
  END IF;
  IF to_regclass('public.refund_recovery_alerts') IS NOT NULL THEN
    RAISE EXCEPTION 'preflight: late refund failure step already applied';
  END IF;
END
$preflight$;

ALTER TABLE public.refund_recovery_cases
  DROP CONSTRAINT refund_recovery_cases_status_check,
  ADD CONSTRAINT refund_recovery_cases_status_check CHECK (status IN ('refunded','refund_pending','pending_seller_recovery','refund_failed')),
  ADD COLUMN refund_attempts integer NOT NULL DEFAULT 0 CHECK (refund_attempts BETWEEN 0 AND 3),
  ADD COLUMN recheck_count integer NOT NULL DEFAULT 0 CHECK (recheck_count >= 0),
  ADD COLUMN next_check_at timestamptz,
  ADD COLUMN last_checked_at timestamptz,
  ADD COLUMN manual_refund_required boolean NOT NULL DEFAULT false,
  -- A failed buyer refund is always visible to staff and always names the refund Stripe failed.
  ADD CONSTRAINT failed_is_flagged CHECK (status <> 'refund_failed' OR (needs_admin_review AND stripe_refund_id IS NOT NULL));
CREATE INDEX refund_recovery_cases_due_idx ON public.refund_recovery_cases (next_check_at) WHERE next_check_at IS NOT NULL;

CREATE OR REPLACE FUNCTION public.refund_recovery_cases_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.case_key <> OLD.case_key OR NEW.order_id <> OLD.order_id OR NEW.seller_id <> OLD.seller_id OR NEW.environment <> OLD.environment THEN
    RAISE EXCEPTION 'refund case identity cannot change';
  END IF;
  IF OLD.status = 'refunded' THEN
    IF NEW.refund_cents <> OLD.refund_cents OR NEW.stripe_refund_id IS DISTINCT FROM OLD.stripe_refund_id OR NEW.status NOT IN ('refunded','refund_failed') THEN
      RAISE EXCEPTION 'a completed refund cannot be changed';
    END IF;
  END IF;
  IF OLD.status = 'refund_failed' THEN
    IF NEW.refund_cents <> OLD.refund_cents THEN RAISE EXCEPTION 'a failed refund keeps its amount'; END IF;
    IF NEW.status = 'pending_seller_recovery' THEN RAISE EXCEPTION 'a failed buyer refund cannot go back to waiting on the seller'; END IF;
    IF NEW.status IN ('refunded','refund_pending') AND NEW.stripe_refund_id IS NOT DISTINCT FROM OLD.stripe_refund_id THEN
      RAISE EXCEPTION 'a failed refund cannot be counted again';
    END IF;
  END IF;
  IF NEW.reversed_cents < OLD.reversed_cents THEN RAISE EXCEPTION 'reversed amount cannot go down'; END IF;
  IF NEW.refund_attempts < OLD.refund_attempts THEN RAISE EXCEPTION 'refund attempts cannot go down'; END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;

-- Cases that already have a buyer refund count it as attempt 1 and are re-read once, straight away.
UPDATE public.refund_recovery_cases SET refund_attempts = 1, next_check_at = now()
 WHERE stripe_refund_id IS NOT NULL AND refund_attempts = 0;

CREATE TABLE public.refund_recovery_alerts (
  alert_key text PRIMARY KEY CHECK (length(alert_key) BETWEEN 8 AND 300),
  case_key text NOT NULL REFERENCES public.refund_recovery_cases(case_key) ON DELETE RESTRICT,
  environment text NOT NULL CHECK (environment IN ('sandbox','live')),
  kind text NOT NULL CHECK (kind IN ('refund_failed_later','manual_refund_required','retry_sent','retry_failed','duplicate_refund','recovered')),
  detail text NOT NULL CHECK (length(detail) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  acknowledged_at timestamptz,
  acknowledged_by uuid,
  CONSTRAINT acknowledged_together CHECK ((acknowledged_at IS NULL) = (acknowledged_by IS NULL))
);
CREATE INDEX refund_recovery_alerts_open_idx ON public.refund_recovery_alerts (created_at) WHERE acknowledged_at IS NULL;

REVOKE ALL ON public.refund_recovery_alerts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.refund_recovery_alerts TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.refund_recovery_alerts TO service_role;
ALTER TABLE public.refund_recovery_alerts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Staff read refund alerts" ON public.refund_recovery_alerts FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'owner'));

-- An alert is a permanent record: only "acknowledged" may be filled in, once.
CREATE FUNCTION public.refund_recovery_alerts_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'refund alerts are permanent records' USING ERRCODE = '42501'; END IF;
  IF NEW.alert_key <> OLD.alert_key OR NEW.case_key <> OLD.case_key OR NEW.environment <> OLD.environment OR NEW.kind <> OLD.kind
     OR NEW.detail <> OLD.detail OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'a refund alert cannot be rewritten' USING ERRCODE = '42501';
  END IF;
  IF OLD.acknowledged_at IS NOT NULL AND (NEW.acknowledged_at IS DISTINCT FROM OLD.acknowledged_at OR NEW.acknowledged_by IS DISTINCT FROM OLD.acknowledged_by) THEN
    RAISE EXCEPTION 'a refund alert is acknowledged once' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER refund_recovery_alerts_guard BEFORE UPDATE OR DELETE ON public.refund_recovery_alerts
  FOR EACH ROW EXECUTE FUNCTION public.refund_recovery_alerts_guard();

COMMIT;
