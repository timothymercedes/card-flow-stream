-- Rehearsal only: full removal. Refuses once a release has been recorded; on production use recovery.sql.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.admin_action_log WHERE action = 'payout_lock_released') THEN RAISE EXCEPTION 'records exist: use recovery.sql'; END IF;
END $$;
DROP FUNCTION public.staff_release_payout_lock(uuid, text);
DROP FUNCTION public.payout_lock_holds_money(uuid);
