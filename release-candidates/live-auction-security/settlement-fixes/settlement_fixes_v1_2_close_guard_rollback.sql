-- ROLLBACK for settlement_fixes_v1_2_close_guard.sql — UNAPPLIED; owner approval required.
-- Removes only the two guards. No row, order, grant or other object is touched.
-- Run BEFORE settlement_fixes_v1_1_seller_deletion_rollback.sql.
BEGIN;
DROP TRIGGER IF EXISTS trg_live_streams_settle_before_close ON public.live_streams;
DROP TRIGGER IF EXISTS trg_live_streams_block_unsettled_truncate ON public.live_streams;
DROP FUNCTION IF EXISTS public.live_streams_settle_before_close();
DROP FUNCTION IF EXISTS public.live_streams_block_unsettled_truncate();
COMMIT;
