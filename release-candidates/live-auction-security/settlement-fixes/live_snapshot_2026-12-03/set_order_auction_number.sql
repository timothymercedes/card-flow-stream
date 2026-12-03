CREATE OR REPLACE FUNCTION public.set_order_auction_number()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.stream_id IS NOT NULL AND NEW.auction_number IS NULL THEN
    SELECT COALESCE(MAX(auction_number), 0) + 1
      INTO NEW.auction_number
      FROM public.orders
     WHERE stream_id = NEW.stream_id;
  END IF;
  RETURN NEW;
END;
$function$

