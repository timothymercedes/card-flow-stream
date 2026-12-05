DO $preflight$
BEGIN
  IF to_regprocedure('public.account_deletion_release_bidder(uuid)') IS NULL THEN
    RAISE EXCEPTION 'preflight: apply settlement_fixes_v1.sql first';
  END IF;
  IF to_regprocedure('public.live_streams_block_unsettled_delete()') IS NULL THEN
    RAISE EXCEPTION 'preflight: apply settlement_fixes_v1_1_seller_deletion.sql first';
  END IF;
  IF to_regprocedure('public.live_streams_settle_before_close()') IS NOT NULL
     OR to_regprocedure('public.live_streams_block_unsettled_truncate()') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.live_streams'::regclass
                 AND tgname IN ('trg_live_streams_settle_before_close', 'trg_live_streams_block_unsettled_truncate')) THEN
    RAISE EXCEPTION 'preflight: addendum v1.2 already applied';
  END IF;
END
$preflight$;

CREATE FUNCTION public.live_streams_settle_before_close()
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
    IF (NEW.status IS DISTINCT FROM OLD.status AND NEW.status IS DISTINCT FROM 'live')
       OR (NEW.is_active IS DISTINCT FROM OLD.is_active AND NEW.is_active IS NOT TRUE)
       OR (NEW.ended_at IS DISTINCT FROM OLD.ended_at AND NEW.ended_at IS NOT NULL)
       OR (OLD.ends_at IS NOT NULL AND NEW.ends_at IS NULL) THEN
      RAISE EXCEPTION 'This show has a winning bidder that is not settled yet. Settle the round first, then pause or end the show'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.shipping_price IS DISTINCT FROM OLD.shipping_price
       OR NEW.shipping_method IS DISTINCT FROM OLD.shipping_method
       OR NEW.shipping_service_tier IS DISTINCT FROM OLD.shipping_service_tier THEN
      RAISE EXCEPTION 'Shipping for this round is locked while a bidder holds it; the change applies from the next round'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.live_streams_settle_before_close() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_live_streams_settle_before_close
  BEFORE UPDATE ON public.live_streams
  FOR EACH ROW EXECUTE FUNCTION public.live_streams_settle_before_close();

CREATE FUNCTION public.live_streams_block_unsettled_truncate()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF EXISTS (SELECT 1 FROM public.live_streams s
              WHERE s.current_bidder_id IS NOT NULL AND s.status IN ('live', 'paused')
                AND NOT (s.winner_id IS NOT DISTINCT FROM s.current_bidder_id
                         AND s.winning_bid IS NOT DISTINCT FROM s.current_bid)) THEN
    RAISE EXCEPTION 'Live shows cannot be emptied while a show has an unsettled winning bidder'
      USING ERRCODE = '42501';
  END IF;
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.live_streams_block_unsettled_truncate() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_live_streams_block_unsettled_truncate
  BEFORE TRUNCATE ON public.live_streams
  FOR EACH STATEMENT EXECUTE FUNCTION public.live_streams_block_unsettled_truncate();
