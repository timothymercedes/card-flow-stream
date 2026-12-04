-- Rollback of the Stage 2 reserve-hold addendum. Refuses while any hold is still active,
-- so an owed amount is never dropped silently; refund_recovery_cases is left untouched.
BEGIN;
DO $$ BEGIN
  IF to_regclass('public.refund_recovery_holds') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.refund_recovery_holds WHERE status = 'active') THEN
      RAISE EXCEPTION 'rollback refused: active refund holds exist; export and resolve them first';
    END IF;
  END IF;
END $$;
DROP TRIGGER IF EXISTS refund_recovery_cases_sync_hold ON public.refund_recovery_cases;
DROP FUNCTION IF EXISTS public.refund_recovery_owed_cents(uuid, text);
DROP TABLE IF EXISTS public.refund_recovery_holds;
DROP FUNCTION IF EXISTS public.refund_recovery_sync_hold();
DROP FUNCTION IF EXISTS public.refund_recovery_holds_guard();
COMMIT;
