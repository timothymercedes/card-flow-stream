-- Flex Live hosting needs a verified account, decided by the database (not only by the page).
-- Replaces live_streams_require_approved_seller: the sale-show rule is unchanged; the Flex branch
-- no longer passes every signed-in member.
CREATE OR REPLACE FUNCTION public.live_streams_require_approved_seller()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF; -- server-side jobs keep working
  IF pg_trigger_depth() > 1 THEN RETURN NEW; END IF; -- next occurrence of an existing recurring show
  IF NEW.mode = 'show_off' AND NEW.stream_type = 'show_off' THEN
    -- Running, pausing or ending a Flex that is already open is unchanged, so a host can always end.
    IF TG_OP = 'UPDATE' AND OLD.mode = 'show_off' AND OLD.stream_type = 'show_off'
       AND OLD.seller_id = NEW.seller_id
       AND NOT (NEW.status IN ('live','paused') AND OLD.status NOT IN ('live','paused')) THEN
      RETURN NEW;
    END IF;
    -- Starting, reopening or converting into a Flex needs a verified host.
    IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = NEW.seller_id
               AND (coalesce(p.live_verified, false) OR p.verification_status IN ('approved','verified'))) THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Account verification is required before hosting Flex Live' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'UPDATE' AND NOT (OLD.mode = 'show_off' AND OLD.stream_type = 'show_off') THEN
    RETURN NEW; -- already a sale show: running, pausing or ending it is unchanged
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = NEW.seller_id AND p.seller_status = 'approved') THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'Seller approval is required before starting a sale show' USING ERRCODE = '42501';
END $function$;
