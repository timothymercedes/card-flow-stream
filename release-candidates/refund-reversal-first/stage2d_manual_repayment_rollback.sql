-- Rollback of stage2d_manual_repayment.sql. A repayment is a permanent financial record, so the
-- rollback refuses while any exists (export them and decide with the owner first).
-- Run before stage2c_late_refund_failure_rollback.sql.
BEGIN;
DO $$ BEGIN
  IF to_regclass('public.refund_manual_repayments') IS NULL THEN
    RAISE EXCEPTION 'rollback: manual repayment step is not applied';
  END IF;
  IF EXISTS (SELECT 1 FROM public.refund_manual_repayments) THEN
    RAISE EXCEPTION 'rollback refused: manual repayments are on record; export them and keep the table';
  END IF;
END $$;
DROP TRIGGER refund_recovery_cases_repaid_guard ON public.refund_recovery_cases;
DROP FUNCTION public.refund_recovery_cases_repaid_guard();
DROP TABLE public.refund_manual_repayments;
DROP FUNCTION public.refund_manual_repayments_guard();
COMMIT;
