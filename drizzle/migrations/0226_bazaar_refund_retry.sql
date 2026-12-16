CREATE OR REPLACE FUNCTION public.bazaar_refund_begin(_order_id uuid, _amount_cents integer, _reason text, _staff uuid, _cancel_order boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE o public.bazaar_orders%ROWTYPE; p public.bazaar_order_private_details%ROWTYPE; v_used integer; v_id uuid; v_pending public.bazaar_order_refunds%ROWTYPE;
BEGIN
  IF NOT public.bazaar_staff_ok(_staff) THEN RAISE EXCEPTION 'STAFF_ONLY'; END IF;
  IF _amount_cents IS NULL OR _amount_cents <= 0 THEN RAISE EXCEPTION 'INVALID_AMOUNT'; END IF;
  IF _reason IS NULL OR length(trim(_reason)) < 3 THEN RAISE EXCEPTION 'REASON_REQUIRED'; END IF;
  SELECT * INTO o FROM public.bazaar_orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ORDER_NOT_FOUND'; END IF;
  IF o.paid_at IS NULL OR o.status IN ('pending_payment','payment_failed','expired') THEN RAISE EXCEPTION 'ORDER_NOT_PAID'; END IF;
  SELECT * INTO p FROM public.bazaar_order_private_details WHERE order_id = _order_id;
  IF p.stripe_payment_intent_id IS NULL OR p.verified_amount_cents IS NULL THEN RAISE EXCEPTION 'PAYMENT_NOT_VERIFIED'; END IF;
  -- A retry of the same still-pending request reuses its provider idempotency key. It cannot create a second refund.
  SELECT * INTO v_pending FROM public.bazaar_order_refunds WHERE order_id = _order_id AND state = 'requested' ORDER BY created_at LIMIT 1;
  IF FOUND THEN
    IF v_pending.reason = trim(_reason) AND v_pending.cancel_order = _cancel_order AND (v_pending.amount_cents = _amount_cents OR _cancel_order) THEN
      RETURN jsonb_build_object('refund_id', v_pending.id, 'payment_intent', p.stripe_payment_intent_id, 'amount_cents', v_pending.amount_cents);
    END IF;
    RAISE EXCEPTION 'REFUND_IN_PROGRESS';
  END IF;
  SELECT COALESCE(sum(amount_cents),0)::integer INTO v_used FROM public.bazaar_order_refunds WHERE order_id = _order_id AND state IN ('requested','confirmed');
  IF v_used + _amount_cents > p.verified_amount_cents THEN RAISE EXCEPTION 'OVER_REFUND: % already returned or in progress of % paid', v_used, p.verified_amount_cents; END IF;
  IF _cancel_order THEN
    IF o.status IN ('shipped','delivered','canceled') THEN RAISE EXCEPTION 'CANNOT_CANCEL: order is %', o.status; END IF;
    IF v_used + _amount_cents <> p.verified_amount_cents THEN RAISE EXCEPTION 'CANCEL_NEEDS_FULL_REFUND'; END IF;
    IF EXISTS (SELECT 1 FROM public.bazaar_order_item_fulfillments f JOIN public.bazaar_order_items i ON i.id = f.order_item_id
               WHERE i.order_id = _order_id AND (f.status IN ('submitted','fulfilled') OR f.supplier_order_ref IS NOT NULL)) THEN
      RAISE EXCEPTION 'CANNOT_CANCEL: a supplier order exists';
    END IF;
  END IF;
  INSERT INTO public.bazaar_order_refunds (order_id, amount_cents, reason, cancel_order, requested_by)
    VALUES (_order_id, _amount_cents, trim(_reason), _cancel_order, _staff) RETURNING id INTO v_id;
  RETURN jsonb_build_object('refund_id', v_id, 'payment_intent', p.stripe_payment_intent_id, 'amount_cents', _amount_cents);
END; $$;

