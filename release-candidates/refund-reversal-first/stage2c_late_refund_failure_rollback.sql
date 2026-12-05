-- Rollback of stage2c_late_refund_failure.sql. Refuses while any buyer refund is in the
-- failed state or any staff alert is unacknowledged, so an unrefunded buyer is never lost.
-- Restores the case guard exactly as migration.sql defines it. Run before rollback.sql.
BEGIN;
DO $$ BEGIN
  IF to_regclass('public.refund_recovery_alerts') IS NULL THEN
    RAISE EXCEPTION 'rollback: late refund failure step is not applied';
  END IF;
  IF to_regclass('public.refund_manual_repayments') IS NOT NULL THEN
    RAISE EXCEPTION 'rollback order: run stage2d_manual_repayment_rollback.sql first';
  END IF;
  IF EXISTS (SELECT 1 FROM public.refund_recovery_cases WHERE status = 'refund_failed') THEN
    RAISE EXCEPTION 'rollback refused: failed buyer refunds exist; export and resolve them first';
  END IF;
  IF EXISTS (SELECT 1 FROM public.refund_recovery_alerts WHERE acknowledged_at IS NULL) THEN
    RAISE EXCEPTION 'rollback refused: unacknowledged refund alerts exist; export and acknowledge them first';
  END IF;
END $$;
DROP TABLE public.refund_recovery_alerts;
DROP FUNCTION public.refund_recovery_alerts_guard();
CREATE OR REPLACE FUNCTION public.refund_recovery_cases_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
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
DROP INDEX public.refund_recovery_cases_due_idx;
ALTER TABLE public.refund_recovery_cases
  DROP CONSTRAINT failed_is_flagged,
  DROP COLUMN refund_attempts, DROP COLUMN recheck_count, DROP COLUMN next_check_at, DROP COLUMN last_checked_at, DROP COLUMN manual_refund_required,
  DROP CONSTRAINT refund_recovery_cases_status_check,
  ADD CONSTRAINT refund_recovery_cases_status_check CHECK (status IN ('refunded','refund_pending','pending_seller_recovery'));
COMMIT;
