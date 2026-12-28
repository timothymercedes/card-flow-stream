CREATE OR REPLACE FUNCTION public.mark_envelope_mailed(_order_id uuid, _seller uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE o public.orders%ROWTYPE; _release timestamptz := now() + interval '14 days';
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND OR o.seller_id IS DISTINCT FROM _seller THEN RAISE EXCEPTION 'order not found'; END IF;
  IF o.envelope_mailed_at IS NOT NULL THEN
    RETURN jsonb_build_object('mailed_at', o.envelope_mailed_at, 'release_at', o.payout_eligible_at, 'already', true);
  END IF;
  IF o.payment_status <> 'paid' OR COALESCE(o.refunded_amount,0) > 0 OR o.status IN ('cancelled','refunded') THEN
    RAISE EXCEPTION 'order is not paid'; END IF;
  IF o.tracking_number IS NOT NULL OR o.label_transaction_id IS NOT NULL OR o.carrier_delivered_at IS NOT NULL THEN
    RAISE EXCEPTION 'order already has tracked shipping'; END IF;
  IF COALESCE(o.amount,0) - COALESCE(o.shipping_amount,0) >= 20 THEN
    RAISE EXCEPTION 'orders of $20 or more need tracked shipping'; END IF;
  UPDATE public.orders SET envelope_mailed_at = now(), shipped_at = COALESCE(shipped_at, now()),
    status = 'shipped', shipping_status = 'shipped', carrier = 'USPS (untracked)', payout_eligible_at = _release
  WHERE id = o.id;
  INSERT INTO public.shipment_events(order_id, shipping_status, source, message)
  VALUES (o.id, 'shipped', 'seller_envelope', 'Mailed without tracking');
  INSERT INTO public.payout_ledger_events(seller_id, order_id, event, amount_cents, reason, details)
  VALUES (o.seller_id, o.id, 'release_scheduled', round(COALESCE(o.seller_payout_amount,0)*100)::bigint,
          'envelope_mailed', jsonb_build_object('release_at', _release, 'rule', 'buyer_confirms_or_14_days'));
  PERFORM public.screen_new_seller_delivery(o.id);
  PERFORM public.notify_user(_user_id => o.buyer_id, _type => 'order', _category => 'marketplace',
    _body => 'Your order "' || COALESCE(o.title,'item') || '" was mailed without tracking. Allow 3–7 business days, then mark it received in your orders.',
    _link => '/orders');
  RETURN jsonb_build_object('mailed_at', now(), 'release_at', _release, 'already', false);
END $function$;
