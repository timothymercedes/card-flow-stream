-- =============================================================================
-- UNAPPLIED REVIEW CANDIDATE — v1.4b (Dec 4 2026). Apply ONLY after v1.4 is applied
-- AND the app version that calls cancel_unstarted_stream is the published one.
-- Separate, explicit owner approval required.
--
-- Removes the signed-in role's table-level DELETE on live_streams. No row rule
-- lets a seller delete today, so nothing in the app depends on it once the three
-- screens use the routine; removing it means a future, mistakenly broad row rule
-- cannot re-open direct deletion of shows with bids. The server credential and
-- the routine (which runs with the table owner's rights) are unaffected.
-- =============================================================================
BEGIN;
DO $$ BEGIN
  IF to_regprocedure('public.cancel_unstarted_stream(uuid)') IS NULL THEN
    RAISE EXCEPTION 'preflight: apply settlement_fixes_v1_4_safe_cancel.sql first';
  END IF;
END $$;
REVOKE DELETE ON public.live_streams FROM authenticated;
COMMIT;
