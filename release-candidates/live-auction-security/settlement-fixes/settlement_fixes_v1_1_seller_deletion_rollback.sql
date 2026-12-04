-- ROLLBACK for settlement_fixes_v1_1_seller_deletion.sql — UNAPPLIED; owner approval required.
-- Removes only the delete guard. No row, order, grant or other object is touched.
-- Run BEFORE settlement_fixes_v1_rollback.sql.
BEGIN;
DROP TRIGGER IF EXISTS trg_live_streams_block_unsettled_delete ON public.live_streams;
DROP FUNCTION IF EXISTS public.live_streams_block_unsettled_delete();
COMMIT;
