-- =============================================================================
-- UNAPPLIED REVIEW CANDIDATE — v1.4 safe cancellation of a show that never started
-- (Dec 4 2026). Additive: one new routine. Independent of Guard V2 / fixes v1–v1.3
-- (may be applied before or after them). Apply to the shared database ONLY after
-- separate, explicit owner approval. Not in any migrations folder.
--
-- Why: the app removes a half-created show when setup fails (three screens, four
-- places) with a direct browser DELETE. Read-only check Dec 4 2026: live_streams
-- has NO delete rule for sellers, so that DELETE silently removes nothing and the
-- half-created show stays behind. This routine is the single reviewed way to
-- remove such a show.
--
-- cancel_unstarted_stream(show):
--   * caller must be signed in and must be the show's seller (taken from the
--     verified session, never from an argument);
--   * the show row is locked first, so a bid or a "go live" cannot interleave;
--   * the show must be 'scheduled', not active, never started, never ended, with
--     no bidder, no winner, no bids, no orders and no receipts;
--   * a show that does not exist or belongs to someone else returns
--     {deleted:false, reason:'not_found'} (same answer, nothing disclosed) so a
--     retry after a successful cancel is harmless;
--   * anything else is refused with an error and nothing is removed.
-- No table, column, policy, grant on tables, trigger or existing row is changed.
-- =============================================================================
BEGIN;

DO $preflight$
BEGIN
  IF to_regclass('public.live_streams') IS NULL OR to_regclass('public.live_bids') IS NULL
     OR to_regclass('public.orders') IS NULL OR to_regclass('public.receipts') IS NULL THEN
    RAISE EXCEPTION 'preflight: live_streams/live_bids/orders/receipts not found';
  END IF;
  IF to_regprocedure('public.cancel_unstarted_stream(uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'preflight: v1.4 already applied';
  END IF;
END
$preflight$;

CREATE FUNCTION public.cancel_unstarted_stream(_stream_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  s record;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to cancel a show' USING ERRCODE = '42501';
  END IF;
  IF _stream_id IS NULL THEN
    RAISE EXCEPTION 'A show is required' USING ERRCODE = '22023';
  END IF;

  SELECT id, seller_id, status, is_active, started_at, ended_at, current_bidder_id, winner_id
    INTO s
    FROM public.live_streams
   WHERE id = _stream_id
   FOR UPDATE;

  IF NOT FOUND OR s.seller_id IS DISTINCT FROM _uid THEN
    RETURN jsonb_build_object('ok', true, 'deleted', false, 'reason', 'not_found');
  END IF;

  IF s.status IS DISTINCT FROM 'scheduled'
     OR s.is_active IS TRUE
     OR s.started_at IS NOT NULL
     OR s.ended_at IS NOT NULL
     OR s.current_bidder_id IS NOT NULL
     OR s.winner_id IS NOT NULL THEN
    RAISE EXCEPTION 'Only a show that has not started can be cancelled this way' USING ERRCODE = '42501';
  END IF;

  IF EXISTS (SELECT 1 FROM public.live_bids b WHERE b.stream_id = _stream_id)
     OR EXISTS (SELECT 1 FROM public.orders o WHERE o.stream_id = _stream_id)
     OR EXISTS (SELECT 1 FROM public.receipts r WHERE r.stream_id = _stream_id) THEN
    RAISE EXCEPTION 'This show already has bids or orders and cannot be cancelled this way' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.live_streams WHERE id = _stream_id;
  RETURN jsonb_build_object('ok', true, 'deleted', true);
END;
$function$;

REVOKE ALL ON FUNCTION public.cancel_unstarted_stream(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_unstarted_stream(uuid) TO authenticated, service_role;

COMMIT;
