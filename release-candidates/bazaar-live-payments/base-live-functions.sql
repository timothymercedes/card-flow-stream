-- Copies of the live PB Bazaar hold and settlement steps (read from the live database Dec 25 2026). run.sh checks them against live-hashes.txt.
CREATE OR REPLACE FUNCTION public.bazaar_reserve_order_inventory(_order_id uuid, _expires_at timestamp with time zone)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_order public.bazaar_orders%ROWTYPE;
  v_calculated_subtotal integer;
  v_var record;
  v_req_qty integer;
  v_available integer;
BEGIN
  SELECT * INTO v_order FROM public.bazaar_orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ORDER_NOT_FOUND: %', _order_id; END IF;
  IF v_order.status <> 'pending_payment' THEN
    RAISE EXCEPTION 'ORDER_NOT_PENDING: order % is in status %', _order_id, v_order.status;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.bazaar_order_items WHERE order_id = _order_id) THEN
    RAISE EXCEPTION 'EMPTY_ORDER: order % has no order items', _order_id;
  END IF;
  SELECT COALESCE(sum(line_total_cents),0)::integer INTO v_calculated_subtotal FROM public.bazaar_order_items WHERE order_id = _order_id;
  IF v_calculated_subtotal <> v_order.subtotal_cents THEN
    RAISE EXCEPTION 'SUBTOTAL_MISMATCH: order subtotal % does not match sum of items %', v_order.subtotal_cents, v_calculated_subtotal;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.bazaar_order_items oi
    JOIN public.bazaar_products p ON p.id = oi.product_id
    JOIN public.bazaar_stores s ON s.id = p.store_id
    WHERE oi.order_id = _order_id
      AND (
        s.slug <> 'pb-bazaar-direct'
        OR NOT (
          (p.status = 'published' AND s.status = 'active')
          OR (v_order.environment = 'sandbox' AND p.status IN ('published','private_test') AND s.status IN ('active','private_test'))
        )
      )
  ) THEN
    RAISE EXCEPTION 'PRODUCT_NOT_SELLABLE: items must belong to active PB Bazaar Direct store or sandbox private_test';
  END IF;
  IF _expires_at IS NULL THEN RAISE EXCEPTION 'EXPIRATION_REQUIRED: _expires_at cannot be null'; END IF;
  IF date_trunc('second', _expires_at) IS DISTINCT FROM _expires_at THEN
    RAISE EXCEPTION 'INVALID_EXPIRATION_PRECISION: _expires_at must have whole-second precision without subseconds (received: %)', _expires_at;
  END IF;
  IF _expires_at <= (now() + interval '29 minutes') OR _expires_at > (now() + interval '36 minutes') THEN
    RAISE EXCEPTION 'INVALID_EXPIRATION_WINDOW: expiration must be 30-35 minutes from now (received: %)', _expires_at;
  END IF;
  FOR v_var IN
    SELECT id, quantity AS base_stock FROM public.bazaar_product_variants
    WHERE id IN (SELECT DISTINCT variant_id FROM public.bazaar_order_items WHERE order_id = _order_id)
    ORDER BY id ASC FOR UPDATE
  LOOP
    SELECT COALESCE(sum(quantity),0)::integer INTO v_req_qty FROM public.bazaar_order_items
      WHERE order_id = _order_id AND variant_id = v_var.id;
    SELECT COALESCE(sum(r.quantity),0) INTO v_available FROM public.bazaar_inventory_reservations r
      WHERE r.variant_id = v_var.id AND r.status = 'active' AND r.expires_at > now() AND r.order_id <> _order_id;
    IF (v_var.base_stock - v_available) < v_req_qty THEN
      RAISE EXCEPTION 'INSUFFICIENT_INVENTORY: variant % has % available, requested %', v_var.id, (v_var.base_stock - v_available), v_req_qty;
    END IF;
    INSERT INTO public.bazaar_inventory_reservations (order_id, variant_id, quantity, expires_at, status, created_at, updated_at)
    VALUES (_order_id, v_var.id, v_req_qty, _expires_at, 'active', now(), now())
    ON CONFLICT (order_id, variant_id) DO UPDATE
      SET quantity = EXCLUDED.quantity, expires_at = EXCLUDED.expires_at, status = 'active', updated_at = now();
  END LOOP;
  RETURN true;
END; $function$;

CREATE OR REPLACE FUNCTION public.bazaar_settle_order(_order_id uuid, _amount integer, _currency text, _stripe_checkout_session_id text, _stripe_payment_intent_id text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  o public.bazaar_orders%ROWTYPE;
  v_priv public.bazaar_order_private_details%ROWTYPE;
  v_calculated_subtotal integer;
  v_var record;
  v_req_qty integer;
  v_res_qty integer;
  v_short boolean := false;
  v_short_variant text := '';
  v_short_reason text := '';
BEGIN
  IF _amount IS NULL OR _amount <= 0 THEN
    RAISE EXCEPTION 'INVALID_SETTLEMENT_AMOUNT: _amount must be a positive integer';
  END IF;
  IF _currency IS NULL OR trim(_currency) = '' OR lower(trim(_currency)) <> 'usd' THEN
    RAISE EXCEPTION 'INVALID_SETTLEMENT_CURRENCY: _currency must be usd';
  END IF;
  IF _stripe_checkout_session_id IS NULL OR trim(_stripe_checkout_session_id) = '' THEN
    RAISE EXCEPTION 'CHECKOUT_SESSION_REQUIRED: settlement requires a valid Stripe Checkout Session ID';
  END IF;
  IF _stripe_payment_intent_id IS NULL OR trim(_stripe_payment_intent_id) = '' THEN
    RAISE EXCEPTION 'PAYMENT_INTENT_REQUIRED: settlement requires a valid Stripe Payment Intent ID';
  END IF;

  SELECT * INTO o FROM public.bazaar_orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ORDER_NOT_FOUND: %', _order_id; END IF;

  IF NOT EXISTS (SELECT 1 FROM public.bazaar_order_items WHERE order_id = _order_id) THEN
    RAISE EXCEPTION 'EMPTY_ORDER: order % has no order items', _order_id;
  END IF;
  SELECT COALESCE(sum(line_total_cents),0)::integer INTO v_calculated_subtotal FROM public.bazaar_order_items WHERE order_id = _order_id;
  IF v_calculated_subtotal <> o.subtotal_cents THEN
    RAISE EXCEPTION 'SUBTOTAL_MISMATCH: order subtotal % does not match sum of items %', o.subtotal_cents, v_calculated_subtotal;
  END IF;
  IF _amount <> o.total_cents OR lower(trim(_currency)) <> lower(o.currency) THEN
    RAISE EXCEPTION 'AMOUNT_MISMATCH: expected % %, received % %', o.total_cents, o.currency, _amount, _currency;
  END IF;

  SELECT * INTO v_priv FROM public.bazaar_order_private_details WHERE order_id = _order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PRIVATE_PAYMENT_DETAILS_MISSING: order % has no private payment details', _order_id;
  END IF;
  IF v_priv.stripe_checkout_session_id IS NULL OR v_priv.stripe_checkout_session_id <> _stripe_checkout_session_id THEN
    RAISE EXCEPTION 'CHECKOUT_SESSION_MISMATCH: stored %, received %', v_priv.stripe_checkout_session_id, _stripe_checkout_session_id;
  END IF;
  IF v_priv.stripe_payment_intent_id IS NOT NULL AND v_priv.stripe_payment_intent_id <> _stripe_payment_intent_id THEN
    RAISE EXCEPTION 'PAYMENT_INTENT_MISMATCH: stored %, received %', v_priv.stripe_payment_intent_id, _stripe_payment_intent_id;
  END IF;

  IF o.status IN ('awaiting_fulfillment_approval','paid_inventory_exception','fulfillment_authorized','shipped','delivered') THEN
    RETURN o.status;
  END IF;

  IF o.status IN ('canceled','expired','payment_failed') THEN
    UPDATE public.bazaar_orders SET status = 'paid_inventory_exception', paid_at = now(), updated_at = now() WHERE id = _order_id;
    UPDATE public.bazaar_order_private_details
    SET verified_amount_cents = _amount, verified_currency = lower(trim(_currency)),
        stripe_payment_intent_id = COALESCE(stripe_payment_intent_id, _stripe_payment_intent_id),
        validation_snapshot = validation_snapshot || jsonb_build_object('late_payment_at', now(), 'previous_status', o.status, 'reason', 'verified_payment_received_after_' || o.status),
        updated_at = now()
    WHERE order_id = _order_id;
    RETURN 'paid_inventory_exception';
  END IF;

  IF o.status <> 'pending_payment' THEN
    RAISE EXCEPTION 'UNEXPECTED_ORDER_STATUS: order % is in status %', _order_id, o.status;
  END IF;

  FOR v_var IN
    SELECT id, quantity AS base_stock FROM public.bazaar_product_variants
    WHERE id IN (SELECT DISTINCT variant_id FROM public.bazaar_order_items WHERE order_id = _order_id)
    ORDER BY id ASC FOR UPDATE
  LOOP
    SELECT COALESCE(sum(quantity),0)::integer INTO v_req_qty FROM public.bazaar_order_items
      WHERE order_id = _order_id AND variant_id = v_var.id;
    SELECT quantity INTO v_res_qty FROM public.bazaar_inventory_reservations
      WHERE order_id = _order_id AND variant_id = v_var.id AND status = 'active' AND expires_at > now();
    IF NOT FOUND THEN
      v_short := true; v_short_variant := v_var.id::text; v_short_reason := 'reservation_missing_or_expired'; EXIT;
    ELSIF v_res_qty < v_req_qty THEN
      v_short := true; v_short_variant := v_var.id::text; v_short_reason := 'reserved_quantity_insufficient'; EXIT;
    ELSIF v_var.base_stock < v_req_qty THEN
      v_short := true; v_short_variant := v_var.id::text; v_short_reason := 'base_stock_insufficient'; EXIT;
    END IF;
  END LOOP;

  IF v_short THEN
    UPDATE public.bazaar_orders SET status = 'paid_inventory_exception', paid_at = now(), updated_at = now() WHERE id = _order_id;
    UPDATE public.bazaar_order_private_details
    SET verified_amount_cents = _amount, verified_currency = lower(trim(_currency)),
        stripe_payment_intent_id = COALESCE(stripe_payment_intent_id, _stripe_payment_intent_id),
        validation_snapshot = validation_snapshot || jsonb_build_object('inventory_exception_at', now(), 'short_variant_id', v_short_variant, 'reason', v_short_reason),
        updated_at = now()
    WHERE order_id = _order_id;
    UPDATE public.bazaar_inventory_reservations SET status = 'released', updated_at = now()
      WHERE order_id = _order_id AND status = 'active';
    RETURN 'paid_inventory_exception';
  ELSE
    FOR v_var IN
      SELECT id FROM public.bazaar_product_variants
      WHERE id IN (SELECT DISTINCT variant_id FROM public.bazaar_order_items WHERE order_id = _order_id)
      ORDER BY id ASC
    LOOP
      SELECT COALESCE(sum(quantity),0)::integer INTO v_req_qty FROM public.bazaar_order_items
        WHERE order_id = _order_id AND variant_id = v_var.id;
      UPDATE public.bazaar_product_variants SET quantity = quantity - v_req_qty, updated_at = now() WHERE id = v_var.id;
    END LOOP;
    UPDATE public.bazaar_inventory_reservations SET status = 'consumed', updated_at = now()
      WHERE order_id = _order_id AND status = 'active';
    UPDATE public.bazaar_orders SET status = 'awaiting_fulfillment_approval', paid_at = now(), updated_at = now() WHERE id = _order_id;
    UPDATE public.bazaar_order_private_details
    SET verified_amount_cents = _amount, verified_currency = lower(trim(_currency)),
        stripe_payment_intent_id = COALESCE(stripe_payment_intent_id, _stripe_payment_intent_id),
        updated_at = now()
    WHERE order_id = _order_id;
    RETURN 'awaiting_fulfillment_approval';
  END IF;
END; $function$;
