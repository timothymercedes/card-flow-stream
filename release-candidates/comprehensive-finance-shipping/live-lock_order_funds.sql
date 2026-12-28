CREATE OR REPLACE FUNCTION public.lock_order_funds(_order_id uuid, _reason text, _notes text DEFAULT NULL::text)
 RETURNS payout_locks
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _o public.orders; _amt BIGINT; _row public.payout_locks;
BEGIN
  SELECT * INTO _o FROM public.orders WHERE id = _order_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'order not found'; END IF;
  _amt := COALESCE(
    (_o.seller_payout_amount * 100)::bigint,
    (_o.amount * (1 - COALESCE(_o.commission_rate,0.05)) * 100)::bigint
  );
  -- Avoid duplicate active lock per (order, reason)
  SELECT * INTO _row FROM public.payout_locks
   WHERE order_id = _order_id AND reason = _reason AND released_at IS NULL LIMIT 1;
  IF FOUND THEN RETURN _row; END IF;

  INSERT INTO public.payout_locks (order_id, user_id, amount_cents, reason, notes)
  VALUES (_order_id, _o.seller_id, _amt, _reason, _notes)
  RETURNING * INTO _row;
  RETURN _row;
END $function$;
