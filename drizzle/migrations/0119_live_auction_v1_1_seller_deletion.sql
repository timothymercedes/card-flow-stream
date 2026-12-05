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
