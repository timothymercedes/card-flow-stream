-- Rollback of v1.4 safe cancellation: removes the routine only. If v1.4b was applied,
-- roll v1.4b back first (this file refuses otherwise, so sellers are never left
-- without any way to remove a half-created show).
BEGIN;
DO $$ BEGIN
  IF NOT has_table_privilege('authenticated', 'public.live_streams', 'DELETE') THEN
    RAISE EXCEPTION 'rollback order: run settlement_fixes_v1_4b_revoke_seller_delete_rollback.sql first';
  END IF;
END $$;
DROP FUNCTION IF EXISTS public.cancel_unstarted_stream(uuid);
COMMIT;
