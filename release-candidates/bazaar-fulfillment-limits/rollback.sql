-- Undo for bazaar-fulfillment-limits. Puts back the two steps exactly as they ran before (the copies below are the
-- bodies applied live as migration 0291) and removes the added Owner step. It removes no record: the two added
-- settings and their values stay in the table and are simply no longer used.
CREATE OR REPLACE FUNCTION public.bazaar_auto_reserve_payment(_supplier_order_id uuid, _charge_cents integer, _payment_ref text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE c public.bazaar_fulfillment_control%ROWTYPE; s public.bazaar_supplier_orders%ROWTYPE; o public.bazaar_orders%ROWTYPE;
  p public.bazaar_supplier_payments%ROWTYPE; a public.bazaar_supplier_automation%ROWTYPE; k public.bazaar_supplier_capability_checks;
  v_spent bigint; v_code text; v_detail text;
BEGIN
  IF _charge_cents IS NULL OR _charge_cents <= 0 THEN RAISE EXCEPTION 'INVALID_CHARGE'; END IF;
  -- One spending decision at a time, so two orders can never both fit under the same remaining limit.
  SELECT * INTO c FROM public.bazaar_fulfillment_control WHERE id = true FOR UPDATE;
  SELECT * INTO s FROM public.bazaar_supplier_orders WHERE id = _supplier_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'SUPPLIER_ORDER_NOT_FOUND'; END IF;
  SELECT * INTO p FROM public.bazaar_supplier_payments WHERE supplier_order_id = _supplier_order_id;
  IF FOUND AND p.state = 'confirmed' THEN RETURN 'already_paid'; END IF;
  IF s.stage NOT IN ('placed', 'payment_ready') OR s.held_reason IS NOT NULL THEN RETURN 'order_not_open'; END IF;
  IF NOT (c.auto_enabled AND NOT c.paused) THEN RETURN 'off'; END IF;
  -- A cancelled or refunded order is never paid for. Checked before everything else, also when a payment was already
  -- started: that payment is then left exactly as it is for a person to check, and is not sent again.
  IF NOT public.bazaar_auto_order_open(s.order_id) THEN
    PERFORM public.bazaar_fulfillment_note_exception(s.order_id, s.id, 'order_not_open', 'The customer''s order was cancelled or refunded, so the supplier was not paid.', true);
    RETURN 'order_not_open';
  END IF;
  IF p.supplier_order_id IS NOT NULL AND p.state = 'reserved' THEN
    -- A payment was started for one amount; a different amount now is never paid without a person looking.
    IF p.amount_cents <> _charge_cents THEN
      PERFORM public.bazaar_fulfillment_note_exception(s.order_id, s.id, 'amount_changed', 'A payment of ' || p.amount_cents || ' cents was started, and the supplier now asks ' || _charge_cents || ' cents.', true);
      RETURN 'amount_changed';
    END IF;
    RETURN 'already_reserved';
  END IF;

  SELECT * INTO o FROM public.bazaar_orders WHERE id = s.order_id FOR UPDATE;
  SELECT * INTO a FROM public.bazaar_supplier_automation WHERE supplier_id = s.supplier_id;
  k := public.bazaar_supplier_capability(s.supplier_id);
  SELECT COALESCE(sum(x.amount_cents), 0) INTO v_spent FROM public.bazaar_supplier_payments x
    WHERE x.state IN ('reserved', 'confirmed') AND x.reserved_at > now() - interval '24 hours';

  IF o.status <> 'fulfillment_authorized' OR o.environment <> 'live' THEN
    v_code := 'order_not_open'; v_detail := 'The order is no longer open for fulfillment (it is ' || o.status || '), so the supplier was not paid.';
  ELSIF NOT COALESCE(a.auto_pay, false) OR k IS NULL OR NOT k.can_pay THEN
    v_code := 'pay_not_enabled'; v_detail := 'Automatic payment is not switched on, or not verified in the last 7 days, for this supplier. The supplier order is placed and waits for payment.';
  ELSIF _charge_cents > c.per_order_limit_cents THEN
    v_code := 'over_order_limit'; v_detail := 'The supplier asks ' || _charge_cents || ' cents, above the per-order limit of ' || c.per_order_limit_cents || ' cents.';
  ELSIF _charge_cents::bigint * 10000 > s.quoted_cost_cents::bigint * (10000 + c.max_cost_increase_bps) THEN
    v_code := 'price_increase'; v_detail := 'The supplier asks ' || _charge_cents || ' cents; checkout was priced on ' || s.quoted_cost_cents || ' cents.';
  ELSIF s.expected_profit_cents - (_charge_cents - s.quoted_cost_cents) < c.min_profit_cents THEN
    v_code := 'unprofitable'; v_detail := 'Paying ' || _charge_cents || ' cents would leave ' || (s.expected_profit_cents - (_charge_cents - s.quoted_cost_cents)) || ' cents, below the minimum of ' || c.min_profit_cents || ' cents.';
  ELSIF v_spent + _charge_cents > c.daily_limit_cents THEN
    -- Not a fault of this order: it waits, and is tried again when earlier spending is more than 24 hours old.
    PERFORM public.bazaar_fulfillment_note_exception(s.order_id, s.id, 'over_daily_limit', 'The 24-hour supplier spending limit of ' || c.daily_limit_cents || ' cents is reached (' || v_spent || ' spent). This order waits.', false);
    UPDATE public.bazaar_supplier_orders SET charge_cents = _charge_cents, next_attempt_at = now() + interval '1 hour', updated_at = now() WHERE id = s.id;
    RETURN 'over_daily_limit';
  END IF;
  IF v_code IS NOT NULL THEN
    PERFORM public.bazaar_fulfillment_note_exception(s.order_id, s.id, v_code, v_detail, true);
    UPDATE public.bazaar_supplier_orders SET charge_cents = _charge_cents, updated_at = now() WHERE id = s.id;
    RETURN v_code;
  END IF;

  INSERT INTO public.bazaar_supplier_payments(supplier_order_id, supplier_id, amount_cents, state) VALUES (s.id, s.supplier_id, _charge_cents, 'reserved')
  ON CONFLICT (supplier_order_id) DO UPDATE SET amount_cents = EXCLUDED.amount_cents, state = 'reserved', reserved_at = now(), settled_at = NULL, note = NULL
    WHERE public.bazaar_supplier_payments.state = 'released';
  UPDATE public.bazaar_supplier_orders SET stage = 'payment_ready', charge_cents = _charge_cents, payment_ref = NULLIF(btrim(COALESCE(_payment_ref, '')), ''), updated_at = now() WHERE id = s.id;
  RETURN 'reserved';
END $$;

CREATE OR REPLACE FUNCTION public.owner_bazaar_fulfillment() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE c public.bazaar_fulfillment_control%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'owner'::public.app_role) THEN RAISE EXCEPTION 'Only the Owner can read PB Bazaar fulfillment'; END IF;
  SELECT * INTO c FROM public.bazaar_fulfillment_control WHERE id = true;
  RETURN jsonb_build_object(
    'control', jsonb_build_object('auto_enabled', c.auto_enabled, 'paused', c.paused, 'per_order_limit_cents', c.per_order_limit_cents,
      'daily_limit_cents', c.daily_limit_cents, 'max_cost_increase_bps', c.max_cost_increase_bps, 'min_profit_cents', c.min_profit_cents, 'updated_at', c.updated_at),
    'suppliers', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'kind', s.kind, 'status', s.status,
        'auto_order', COALESCE(a.auto_order, false), 'auto_pay', COALESCE(a.auto_pay, false),
        'check', (SELECT jsonb_build_object('can_order', k.can_order, 'can_pay', k.can_pay, 'balance_cents', k.balance_cents, 'detail', k.detail, 'checked_at', k.checked_at,
                    'fresh', k.checked_at > now() - interval '7 days')
                  FROM public.bazaar_supplier_capability_checks k WHERE k.supplier_id = s.id ORDER BY k.id DESC LIMIT 1)) ORDER BY s.name)
      FROM public.bazaar_suppliers s LEFT JOIN public.bazaar_supplier_automation a ON a.supplier_id = s.id WHERE NOT s.is_demo AND s.status = 'connected'), '[]'::jsonb),
    'money', (SELECT jsonb_build_object(
        'paid_orders', count(*),
        'revenue_cents', COALESCE(sum(o.subtotal_cents + o.shipping_cents), 0),
        'tax_cents', COALESCE(sum(o.tax_cents), 0))
      FROM public.bazaar_orders o WHERE o.environment = 'live' AND o.paid_at IS NOT NULL)
      || jsonb_build_object(
        'refunded_cents', (SELECT COALESCE(sum(r.amount_cents), 0) FROM public.bazaar_order_refunds r JOIN public.bazaar_orders o ON o.id = r.order_id WHERE o.environment = 'live' AND r.confirmed_at IS NOT NULL),
        'supplier_paid_cents', (SELECT COALESCE(sum(p.amount_cents), 0) FROM public.bazaar_supplier_payments p WHERE p.state = 'confirmed'),
        'supplier_reserved_cents', (SELECT COALESCE(sum(p.amount_cents), 0) FROM public.bazaar_supplier_payments p WHERE p.state = 'reserved'),
        'spent_24h_cents', (SELECT COALESCE(sum(p.amount_cents), 0) FROM public.bazaar_supplier_payments p WHERE p.state IN ('reserved', 'confirmed') AND p.reserved_at > now() - interval '24 hours'),
        'automatic_revenue_cents', (SELECT COALESCE(sum(o.subtotal_cents + o.shipping_cents), 0) FROM public.bazaar_orders o WHERE EXISTS (SELECT 1 FROM public.bazaar_supplier_payments p JOIN public.bazaar_supplier_orders s ON s.id = p.supplier_order_id WHERE s.order_id = o.id AND p.state = 'confirmed'))),
    'stages', COALESCE((SELECT jsonb_object_agg(x.stage, x.n) FROM (SELECT CASE WHEN s.held_reason IS NOT NULL THEN 'held' ELSE s.stage END AS stage, count(*) AS n FROM public.bazaar_supplier_orders s GROUP BY 1) x), '{}'::jsonb),
    'waiting_manual', (SELECT count(*) FROM public.bazaar_orders o WHERE o.environment = 'live' AND o.status = 'awaiting_fulfillment_approval'),
    'exceptions', COALESCE((SELECT jsonb_agg(to_jsonb(e) ORDER BY e.id DESC) FROM (
        SELECT x.id, x.order_id, o.order_number, x.supplier_order_id, x.code, x.detail, x.created_at
        FROM public.bazaar_fulfillment_exceptions x JOIN public.bazaar_orders o ON o.id = x.order_id WHERE x.resolved_at IS NULL ORDER BY x.id DESC LIMIT 50) e), '[]'::jsonb),
    'orders', COALESCE((SELECT jsonb_agg(to_jsonb(e) ORDER BY e.created_at DESC) FROM (
        SELECT s.id, o.order_number, sp.name AS supplier, s.stage, s.held_reason, s.quoted_cost_cents, s.charge_cents, s.expected_profit_cents,
               (o.subtotal_cents + o.shipping_cents) AS revenue_cents, s.carrier, s.tracking_number, s.attempts, s.last_error, s.created_at
        FROM public.bazaar_supplier_orders s JOIN public.bazaar_orders o ON o.id = s.order_id JOIN public.bazaar_suppliers sp ON sp.id = s.supplier_id
        ORDER BY s.created_at DESC LIMIT 50) e), '[]'::jsonb));
END $$;

DROP FUNCTION IF EXISTS public.owner_set_bazaar_fulfillment_limits(boolean, integer, integer, integer, integer, integer, integer, text);

REVOKE ALL ON FUNCTION public.bazaar_auto_confirm_costs(uuid, text, integer) FROM service_role;
DROP FUNCTION IF EXISTS public.bazaar_auto_confirm_costs(uuid, text, integer);
