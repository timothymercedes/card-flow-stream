CREATE OR REPLACE FUNCTION public.confirm_envelope_received(_order_id uuid, _buyer uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE o public.orders%ROWTYPE;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND OR o.buyer_id IS DISTINCT FROM _buyer THEN RAISE EXCEPTION 'order not found'; END IF;
  IF o.envelope_mailed_at IS NULL THEN RAISE EXCEPTION 'order was not mailed as an untracked envelope'; END IF;
  IF o.buyer_received_at IS NOT NULL THEN
    RETURN jsonb_build_object('received_at', o.buyer_received_at, 'already', true);
  END IF;
  IF o.payment_status <> 'paid' OR COALESCE(o.refunded_amount,0) > 0 THEN RAISE EXCEPTION 'order is not paid'; END IF;
  UPDATE public.orders SET buyer_received_at = now(), delivered_at = COALESCE(delivered_at, now()),
    status = 'delivered', shipping_status = 'delivered',
    payout_eligible_at = LEAST(COALESCE(payout_eligible_at, now()), now())
  WHERE id = o.id;
  INSERT INTO public.shipment_events(order_id, shipping_status, source, message)
  VALUES (o.id, 'delivered', 'buyer_confirmed', 'Buyer confirmed receipt');
  INSERT INTO public.payout_ledger_events(seller_id, order_id, event, amount_cents, reason, details)
  VALUES (o.seller_id, o.id, 'release_scheduled', round(COALESCE(o.seller_payout_amount,0)*100)::bigint,
          'buyer_confirmed_receipt', jsonb_build_object('release_at', now()));
  PERFORM public.notify_user(_user_id => o.seller_id, _type => 'order', _category => 'marketplace',
    _body => 'The buyer confirmed they received "' || COALESCE(o.title,'item') || '".', _link => '/payouts');
  RETURN jsonb_build_object('received_at', now(), 'already', false);
END $function$;
