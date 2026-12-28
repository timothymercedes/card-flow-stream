-- CANDIDATE ONLY. Existing orders and dates are not backfilled.
ALTER TABLE public.orders ADD COLUMN untracked_completed_at timestamptz;
GRANT SELECT(untracked_completed_at) ON public.orders TO authenticated;
CREATE FUNCTION public.guard_untracked_completion() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF current_user IN ('anon','authenticated') AND ((TG_OP='INSERT' AND NEW.untracked_completed_at IS NOT NULL)
 OR (TG_OP='UPDATE' AND NEW.untracked_completed_at IS DISTINCT FROM OLD.untracked_completed_at))
 THEN RAISE EXCEPTION 'Only trusted completion can set this evidence'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_untracked_completion BEFORE INSERT OR UPDATE OF untracked_completed_at ON public.orders
 FOR EACH ROW EXECUTE FUNCTION public.guard_untracked_completion();
CREATE OR REPLACE FUNCTION public.mark_envelope_mailed(_order_id uuid, _seller uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE o public.orders%ROWTYPE; _release timestamptz := now() + interval '14 days 4 hours';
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
    status = 'shipped', shipping_status = 'shipped', carrier = 'USPS (untracked)', payout_eligible_at = NULL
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
    payout_eligible_at = COALESCE(untracked_completed_at, now()) + interval '4 hours'
  WHERE id = o.id;
  INSERT INTO public.shipment_events(order_id, shipping_status, source, message)
  VALUES (o.id, 'delivered', 'buyer_confirmed', 'Buyer confirmed receipt');
  INSERT INTO public.payout_ledger_events(seller_id, order_id, event, amount_cents, reason, details)
  VALUES (o.seller_id, o.id, 'release_scheduled', round(COALESCE(o.seller_payout_amount,0)*100)::bigint,
          'buyer_confirmed_receipt', jsonb_build_object('release_at', COALESCE(o.untracked_completed_at, now()) + interval '4 hours'));
  PERFORM public.notify_user(_user_id => o.seller_id, _type => 'order', _category => 'marketplace',
    _body => 'The buyer confirmed they received "' || COALESCE(o.title,'item') || '".', _link => '/payouts');
  RETURN jsonb_build_object('received_at', now(), 'already', false);
END $function$;

CREATE FUNCTION public.complete_untracked_orders(_limit int DEFAULT 200) RETURNS int
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE o public.orders; changed int:=0; at_time timestamptz:=now();
BEGIN
 FOR o IN SELECT * FROM public.orders x WHERE x.payment_status='paid' AND coalesce(x.refunded_amount,0)=0
 AND x.status='shipped' AND x.envelope_mailed_at <= at_time - interval '14 days'
 AND x.buyer_received_at IS NULL AND x.untracked_completed_at IS NULL
 AND x.tracking_number IS NULL AND x.label_transaction_id IS NULL AND x.carrier_delivered_at IS NULL
 AND public.order_payout_block_reason(x.id) IS NULL
 ORDER BY x.envelope_mailed_at,x.id LIMIT greatest(1,least(coalesce(_limit,200),200)) FOR UPDATE SKIP LOCKED
 LOOP
   UPDATE public.orders SET status='completed',untracked_completed_at=at_time,payout_eligible_at=at_time+interval '4 hours' WHERE id=o.id;
   INSERT INTO public.shipment_events(order_id,source,message)
    VALUES(o.id,'envelope_auto_completed','Automatically completed after 14 days without an unresolved delivery issue; not carrier-confirmed delivery');
   INSERT INTO public.payout_ledger_events(seller_id,order_id,event,amount_cents,reason,details)
    VALUES(o.seller_id,o.id,'release_scheduled',round(coalesce(o.seller_payout_amount,0)*100)::bigint,
    'untracked_auto_completion',jsonb_build_object('release_at',at_time+interval '4 hours'));
   PERFORM public.recalc_seller_trust(o.seller_id);
   PERFORM public.notify_user(_user_id=>o.buyer_id,_type=>'order',_category=>'marketplace',
    _body=>'Your untracked order was automatically completed after 14 days. This is not carrier delivery proof. Report a problem from your order if it has not arrived.',_link=>'/orders');
   changed:=changed+1;
 END LOOP;
 RETURN changed;
END $$;
REVOKE ALL ON FUNCTION public.complete_untracked_orders(int) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.complete_untracked_orders(int) TO service_role;
