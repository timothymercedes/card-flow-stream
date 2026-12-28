CREATE OR REPLACE FUNCTION public.release_order_funds(_order_id uuid, _reason text DEFAULT NULL::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _n INTEGER;
BEGIN
  UPDATE public.payout_locks SET released_at = now()
   WHERE order_id = _order_id AND released_at IS NULL
     AND (_reason IS NULL OR reason = _reason);
  GET DIAGNOSTICS _n = ROW_COUNT;
  RETURN _n;
END $function$;
