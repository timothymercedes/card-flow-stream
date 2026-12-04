-- Rollback of migration.sql (refund_recovery_cases). Run stage2_reserve_holds_rollback.sql first.
-- Refuses while any buyer refund is still waiting, so a pending refund is never lost.
BEGIN;
DO $$ BEGIN
  IF to_regclass('public.refund_recovery_holds') IS NOT NULL THEN
    RAISE EXCEPTION 'rollback order: run stage2_reserve_holds_rollback.sql first';
  END IF;
  IF to_regclass('public.refund_recovery_alerts') IS NOT NULL THEN
    RAISE EXCEPTION 'rollback order: run stage2c_late_refund_failure_rollback.sql first';
  END IF;
  IF to_regclass('public.refund_recovery_cases') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.refund_recovery_cases WHERE status <> 'refunded') THEN
      RAISE EXCEPTION 'rollback refused: unfinished refund cases exist; export and resolve them first';
    END IF;
  END IF;
END $$;
DROP TABLE IF EXISTS public.refund_recovery_cases;
DROP FUNCTION IF EXISTS public.refund_recovery_cases_guard();
COMMIT;
