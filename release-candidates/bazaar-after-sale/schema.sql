-- PB Bazaar after the sale: staff refunds (with stock returned when nothing was sent) and shipped / delivered records.
-- Additive only. Test-mode orders only, as every PB Bazaar order is today. No supplier is contacted by anything here.
CREATE TABLE IF NOT EXISTS public.bazaar_order_refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.bazaar_orders(id),
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  reason text NOT NULL CHECK (length(trim(reason)) >= 3),
  cancel_order boolean NOT NULL DEFAULT false,
  state text NOT NULL DEFAULT 'requested' CHECK (state IN ('requested','confirmed','failed')),
  stripe_refund_id text UNIQUE,
  restocked boolean NOT NULL DEFAULT false,
  failure text,
  requested_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  confirmed_at timestamptz
);
CREATE INDEX IF NOT EXISTS bazaar_order_refunds_order_idx ON public.bazaar_order_refunds(order_id);
CREATE TABLE IF NOT EXISTS public.bazaar_order_shipments (
  order_id uuid PRIMARY KEY REFERENCES public.bazaar_orders(id),
  carrier text NOT NULL CHECK (length(trim(carrier)) BETWEEN 2 AND 40),
  tracking_number text NOT NULL CHECK (length(trim(tracking_number)) BETWEEN 4 AND 80),
  shipped_at timestamptz NOT NULL DEFAULT now(),
  shipped_by uuid NOT NULL,
  delivered_at timestamptz,
  delivered_by uuid
);
GRANT SELECT ON public.bazaar_order_refunds, public.bazaar_order_shipments TO authenticated;
GRANT ALL ON public.bazaar_order_refunds, public.bazaar_order_shipments TO service_role;
ALTER TABLE public.bazaar_order_refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bazaar_order_shipments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Buyer or staff reads bazaar refunds" ON public.bazaar_order_refunds FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.bazaar_orders o WHERE o.id = order_id AND (o.buyer_id = auth.uid() OR public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'owner'::public.app_role))));
CREATE POLICY "Buyer or staff reads bazaar shipments" ON public.bazaar_order_shipments FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.bazaar_orders o WHERE o.id = order_id AND (o.buyer_id = auth.uid() OR public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'owner'::public.app_role))));

CREATE OR REPLACE FUNCTION public.bazaar_staff_ok(_staff uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT public.has_role(_staff, 'admin'::public.app_role) OR public.has_role(_staff, 'owner'::public.app_role);
$$;

-- Step 1 of a refund: reserve the amount under the order lock, so two staff members can never return more than was paid.
CREATE OR REPLACE FUNCTION public.bazaar_refund_begin(_order_id uuid, _amount_cents integer, _reason text, _staff uuid, _cancel_order boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE o public.bazaar_orders%ROWTYPE; p public.bazaar_order_private_details%ROWTYPE; v_used integer; v_id uuid;
BEGIN
  IF NOT public.bazaar_staff_ok(_staff) THEN RAISE EXCEPTION 'STAFF_ONLY'; END IF;
  IF _amount_cents IS NULL OR _amount_cents <= 0 THEN RAISE EXCEPTION 'INVALID_AMOUNT'; END IF;
  IF _reason IS NULL OR length(trim(_reason)) < 3 THEN RAISE EXCEPTION 'REASON_REQUIRED'; END IF;
  SELECT * INTO o FROM public.bazaar_orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ORDER_NOT_FOUND'; END IF;
  IF o.paid_at IS NULL OR o.status IN ('pending_payment','payment_failed','expired') THEN RAISE EXCEPTION 'ORDER_NOT_PAID'; END IF;
  SELECT * INTO p FROM public.bazaar_order_private_details WHERE order_id = _order_id;
  IF p.stripe_payment_intent_id IS NULL OR p.verified_amount_cents IS NULL THEN RAISE EXCEPTION 'PAYMENT_NOT_VERIFIED'; END IF;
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
  RETURN jsonb_build_object('refund_id', v_id, 'payment_intent', p.stripe_payment_intent_id);
END; $$;

-- Step 2: only after the payment provider confirms. Cancelling returns the stock exactly once.
CREATE OR REPLACE FUNCTION public.bazaar_refund_confirm(_refund_id uuid, _stripe_refund_id text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE r public.bazaar_order_refunds%ROWTYPE; o public.bazaar_orders%ROWTYPE; v record; v_had_stock boolean;
BEGIN
  IF _stripe_refund_id IS NULL OR trim(_stripe_refund_id) = '' THEN RAISE EXCEPTION 'REFUND_ID_REQUIRED'; END IF;
  SELECT * INTO r FROM public.bazaar_order_refunds WHERE id = _refund_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'REFUND_NOT_FOUND'; END IF;
  SELECT * INTO o FROM public.bazaar_orders WHERE id = r.order_id FOR UPDATE;
  SELECT * INTO r FROM public.bazaar_order_refunds WHERE id = _refund_id FOR UPDATE;
  IF r.state = 'confirmed' THEN RETURN 'already_confirmed'; END IF;
  UPDATE public.bazaar_order_refunds SET state = 'confirmed', stripe_refund_id = _stripe_refund_id, confirmed_at = now(), failure = NULL WHERE id = _refund_id;
  IF r.cancel_order AND o.status NOT IN ('shipped','delivered','canceled') THEN
    v_had_stock := o.status IN ('awaiting_fulfillment_approval','fulfillment_authorized');   -- stock was taken only for these
    IF v_had_stock THEN
      FOR v IN SELECT variant_id, sum(quantity)::integer AS q FROM public.bazaar_order_items WHERE order_id = o.id GROUP BY variant_id ORDER BY variant_id LOOP
        UPDATE public.bazaar_product_variants SET quantity = quantity + v.q, updated_at = now() WHERE id = v.variant_id;
      END LOOP;
      UPDATE public.bazaar_order_refunds SET restocked = true WHERE id = _refund_id;
    END IF;
    UPDATE public.bazaar_order_item_fulfillments SET status = 'canceled', updated_at = now()
      WHERE order_item_id IN (SELECT id FROM public.bazaar_order_items WHERE order_id = o.id) AND status IN ('awaiting_admin_authorization','authorized');
    UPDATE public.bazaar_orders SET status = 'canceled', updated_at = now() WHERE id = o.id;
  END IF;
  BEGIN
    PERFORM public.notify_user(_user_id => o.buyer_id, _type => 'order', _category => 'orders',
      _body => 'A refund of $' || to_char(r.amount_cents / 100.0, 'FM999999990.00') || ' was issued for your PB Bazaar order ' || o.order_number || '.',
      _link => '/bazaar/orders/' || o.id::text);
  EXCEPTION WHEN OTHERS THEN NULL; END;
  RETURN 'confirmed';
END; $$;

CREATE OR REPLACE FUNCTION public.bazaar_refund_failed(_refund_id uuid, _message text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO '' AS $$
  UPDATE public.bazaar_order_refunds SET state = 'failed', failure = left(COALESCE(_message, 'failed'), 300) WHERE id = _refund_id AND state = 'requested';
$$;

CREATE OR REPLACE FUNCTION public.bazaar_mark_shipped(_order_id uuid, _staff uuid, _carrier text, _tracking text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE o public.bazaar_orders%ROWTYPE;
BEGIN
  IF NOT public.bazaar_staff_ok(_staff) THEN RAISE EXCEPTION 'STAFF_ONLY'; END IF;
  SELECT * INTO o FROM public.bazaar_orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ORDER_NOT_FOUND'; END IF;
  IF o.status = 'shipped' THEN RETURN 'already_shipped'; END IF;
  IF o.status <> 'fulfillment_authorized' THEN RAISE EXCEPTION 'NOT_APPROVED: only an order approved for fulfillment can be marked shipped (it is %)', o.status; END IF;
  INSERT INTO public.bazaar_order_shipments (order_id, carrier, tracking_number, shipped_by) VALUES (_order_id, trim(_carrier), trim(_tracking), _staff);
  UPDATE public.bazaar_order_item_fulfillments SET status = 'fulfilled', updated_at = now()
    WHERE order_item_id IN (SELECT id FROM public.bazaar_order_items WHERE order_id = _order_id) AND status = 'authorized';
  UPDATE public.bazaar_orders SET status = 'shipped', updated_at = now() WHERE id = _order_id;
  BEGIN
    PERFORM public.notify_user(_user_id => o.buyer_id, _type => 'order', _category => 'orders',
      _body => 'Your PB Bazaar order ' || o.order_number || ' has shipped with ' || trim(_carrier) || ' (tracking ' || trim(_tracking) || ').', _link => '/bazaar/orders/' || o.id::text);
  EXCEPTION WHEN OTHERS THEN NULL; END;
  RETURN 'shipped';
END; $$;

CREATE OR REPLACE FUNCTION public.bazaar_mark_delivered(_order_id uuid, _staff uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE o public.bazaar_orders%ROWTYPE;
BEGIN
  IF NOT public.bazaar_staff_ok(_staff) THEN RAISE EXCEPTION 'STAFF_ONLY'; END IF;
  SELECT * INTO o FROM public.bazaar_orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ORDER_NOT_FOUND'; END IF;
  IF o.status = 'delivered' THEN RETURN 'already_delivered'; END IF;
  IF o.status <> 'shipped' THEN RAISE EXCEPTION 'NOT_SHIPPED'; END IF;
  UPDATE public.bazaar_order_shipments SET delivered_at = now(), delivered_by = _staff WHERE order_id = _order_id;
  UPDATE public.bazaar_orders SET status = 'delivered', updated_at = now() WHERE id = _order_id;
  RETURN 'delivered';
END; $$;

REVOKE ALL ON FUNCTION public.bazaar_staff_ok(uuid), public.bazaar_refund_begin(uuid, integer, text, uuid, boolean), public.bazaar_refund_confirm(uuid, text),
  public.bazaar_refund_failed(uuid, text), public.bazaar_mark_shipped(uuid, uuid, text, text), public.bazaar_mark_delivered(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bazaar_staff_ok(uuid), public.bazaar_refund_begin(uuid, integer, text, uuid, boolean), public.bazaar_refund_confirm(uuid, text),
  public.bazaar_refund_failed(uuid, text), public.bazaar_mark_shipped(uuid, uuid, text, text), public.bazaar_mark_delivered(uuid, uuid) TO service_role;
