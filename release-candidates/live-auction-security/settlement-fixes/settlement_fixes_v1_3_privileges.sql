-- =============================================================================
-- UNAPPLIED REVIEW CANDIDATE — v1.3 privileges addendum (Dec 4 2026)
-- Closes REMAINING_ISSUES item 5. Independent of Guard V2 / fixes v1–v1.2 (may be
-- applied before or after them). Apply to the shared database ONLY after separate,
-- explicit owner approval. Not in any migrations folder.
--
-- Today (read-only check Dec 4 2026): anon and authenticated hold TRUNCATE on
-- live_streams and live_bids, and anon holds DELETE on live_streams and
-- INSERT/UPDATE/DELETE on live_bids. Row security has no policy that lets those
-- roles use the row privileges, and the app's data interface cannot TRUNCATE, so
-- nothing uses them; they are removed so the protection no longer depends on row
-- security alone (TRUNCATE is not covered by row security at all).
--
-- NOT changed: authenticated INSERT/UPDATE/DELETE (the app's seller paths and the
-- existing policies/triggers decide those), SELECT for anyone, service_role,
-- policies, triggers, functions, rows.
-- =============================================================================
BEGIN;
DO $$ BEGIN
  IF to_regclass('public.live_streams') IS NULL OR to_regclass('public.live_bids') IS NULL THEN
    RAISE EXCEPTION 'preflight: live_streams/live_bids not found';
  END IF;
END $$;
REVOKE TRUNCATE ON public.live_streams, public.live_bids FROM anon, authenticated;
REVOKE DELETE ON public.live_streams FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.live_bids FROM anon;
COMMIT;
