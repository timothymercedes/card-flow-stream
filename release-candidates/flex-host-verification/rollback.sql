-- Restores the function exactly as it is on the live database on Dec 28 2026. Changes no rows.
CREATE OR REPLACE FUNCTION public.live_streams_require_approved_seller()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF; -- server-side jobs keep working
  IF pg_trigger_depth() > 1 THEN RETURN NEW; END IF; -- next occurrence of an existing recurring show
  IF NEW.mode = 'show_off' AND NEW.stream_type = 'show_off' THEN RETURN NEW; END IF; -- Flex is open to members
  IF TG_OP = 'UPDATE' AND NOT (OLD.mode = 'show_off' AND OLD.stream_type = 'show_off') THEN
    RETURN NEW; -- already a sale show: running, pausing or ending it is unchanged
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = NEW.seller_id AND p.seller_status = 'approved') THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'Seller approval is required before starting a sale show' USING ERRCODE = '42501';
END $function$;
