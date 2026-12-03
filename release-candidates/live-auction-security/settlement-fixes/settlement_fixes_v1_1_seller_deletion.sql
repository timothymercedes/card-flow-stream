-- =============================================================================
-- UNAPPLIED REVIEW CANDIDATE — settlement fixes v1.1 addendum (Dec 3 2026)
-- Layered on settlement_fixes_v1.sql (also unapplied). Not in supabase/migrations.
-- Apply to the shared database ONLY after separate, explicit owner approval.
--
-- Gap closed: live_streams.seller_id references profiles ON DELETE CASCADE and
-- live_bids.stream_id references live_streams ON DELETE CASCADE. Deleting a SELLER's
-- account (or the show row) while a round has an unsettled winning bidder therefore
-- removes the show and its whole bid history, and the buyer's win is never settled.
-- settlement_fixes_v1 only protects the BUYER side (account_deletion_release_bidder).
--
-- Change: one BEFORE DELETE row trigger on live_streams that refuses to delete a
-- live or paused show whose current high bidder is not settled. It also fires for
-- cascaded deletes (profile / account removal), for every role. Ended shows, shows
-- without a bidder and settled rounds delete exactly as today.
-- No table, column, grant, policy, index or existing row is changed.
-- =============================================================================
BEGIN;

DO $preflight$
BEGIN
  IF to_regprocedure('public.account_deletion_release_bidder(uuid)') IS NULL THEN
    RAISE EXCEPTION 'preflight: apply settlement_fixes_v1.sql first';
  END IF;
  IF to_regprocedure('public.live_streams_block_unsettled_delete()') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.live_streams'::regclass
                 AND tgname = 'trg_live_streams_block_unsettled_delete') THEN
    RAISE EXCEPTION 'preflight: addendum already applied';
  END IF;
END
$preflight$;

CREATE FUNCTION public.live_streams_block_unsettled_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF OLD.current_bidder_id IS NOT NULL
     AND OLD.status IN ('live', 'paused')
     AND NOT (OLD.winner_id IS NOT DISTINCT FROM OLD.current_bidder_id
              AND OLD.winning_bid IS NOT DISTINCT FROM OLD.current_bid) THEN
    RAISE EXCEPTION 'A show with an unsettled winning bidder cannot be deleted; the round must be settled first'
      USING ERRCODE = '23503';
  END IF;
  RETURN OLD;
END;
$function$;
REVOKE ALL ON FUNCTION public.live_streams_block_unsettled_delete() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_live_streams_block_unsettled_delete
  BEFORE DELETE ON public.live_streams
  FOR EACH ROW EXECUTE FUNCTION public.live_streams_block_unsettled_delete();

COMMIT;
