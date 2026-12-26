-- PB Bazaar automatic supplier fulfillment: two more spending rules (Owner direction, Dec 26 2026).
--   * a supplier price increase must stay within the allowed percentage AND within an allowed amount;
--   * an order must keep at least the minimum profit amount AND at least a minimum share of what the customer paid
--     for goods and shipping (sales tax is never counted).
-- Applying this changes no behaviour: the two new settings start at "no extra rule" (the widest amount, 0%), so every
-- decision is the same as before until the Owner's limits are set (owner-limits.sql). It switches nothing on.
-- It replaces two live steps (the spending decision and the Owner's dashboard read) and adds one Owner step.
ALTER TABLE public.bazaar_fulfillment_control
  ADD COLUMN IF NOT EXISTS max_cost_increase_cents integer NOT NULL DEFAULT 100000 CONSTRAINT bazaar_fulfillment_control_max_cost_increase_cents_check CHECK (max_cost_increase_cents BETWEEN 0 AND 100000),
  ADD COLUMN IF NOT EXISTS min_profit_bps integer NOT NULL DEFAULT 0 CONSTRAINT bazaar_fulfillment_control_min_profit_bps_check CHECK (min_profit_bps BETWEEN 0 AND 9000);

-- Supplier-order costs are private, written only by the trusted cost-confirmation step. Legacy records with no
-- cost breakdown stay in the exception queue when the net margin rule is enabled; no guessed fee is accepted.
ALTER TABLE public.bazaar_supplier_orders
  ADD COLUMN IF NOT EXISTS actual_payment_fee_cents integer CONSTRAINT bazaar_supplier_orders_actual_fee_check CHECK (actual_payment_fee_cents >= 0),
  ADD COLUMN IF NOT EXISTS other_cost_cents integer CONSTRAINT bazaar_supplier_orders_other_cost_check CHECK (other_cost_cents >= 0);

CREATE FUNCTION public.bazaar_auto_confirm_costs(_supplier_order_id uuid, _payment_intent_id text, _fee_cents integer) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE s public.bazaar_supplier_orders%ROWTYPE; p public.bazaar_order_private_details%ROWTYPE; v_other numeric;
BEGIN
  SELECT * INTO s FROM public.bazaar_supplier_orders WHERE id = _supplier_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'SUPPLIER_ORDER_NOT_FOUND'; END IF;
  SELECT * INTO p FROM public.bazaar_order_private_details WHERE order_id = s.order_id;
  IF p.stripe_payment_intent_id IS DISTINCT FROM _payment_intent_id OR _payment_intent_id IS NULL OR _fee_cents IS NULL OR _fee_cents < 0 THEN RETURN false; END IF;
  IF jsonb_typeof(p.validation_snapshot #> '{automation_costs,other_cost_cents}') IS DISTINCT FROM 'number' THEN RETURN false; END IF;
  v_other := (p.validation_snapshot #>> '{automation_costs,other_cost_cents}')::numeric;
  IF v_other < 0 OR v_other > 2147483647 OR v_other <> trunc(v_other) THEN RETURN false; END IF;
  UPDATE public.bazaar_supplier_orders SET actual_payment_fee_cents = _fee_cents, other_cost_cents = v_other::integer, updated_at = now() WHERE id = s.id;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.bazaar_auto_confirm_costs(uuid, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bazaar_auto_confirm_costs(uuid, text, integer) TO service_role;

-- The spending decision, with the two added rules. Everything else is unchanged.
CREATE OR REPLACE FUNCTION public.bazaar_auto_reserve_payment(_supplier_order_id uuid, _charge_cents integer, _payment_ref text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE c public.bazaar_fulfillment_control%ROWTYPE; s public.bazaar_supplier_orders%ROWTYPE; o public.bazaar_orders%ROWTYPE;
  p public.bazaar_supplier_payments%ROWTYPE; a public.bazaar_supplier_automation%ROWTYPE; k public.bazaar_supplier_capability_checks;
  v_spent bigint; v_code text; v_detail text; v_profit bigint; v_revenue bigint;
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

  -- What the order keeps if the supplier is paid this amount, and what the customer paid for goods and shipping
  -- (never sales tax, which is not earnings).
  v_profit := s.expected_profit_cents::bigint - (_charge_cents - s.quoted_cost_cents);
  v_revenue := COALESCE(o.subtotal_cents, 0)::bigint + COALESCE(o.shipping_cents, 0);

  IF s.actual_payment_fee_cents IS NOT NULL AND s.other_cost_cents IS NOT NULL THEN
    v_profit := v_revenue - _charge_cents - s.actual_payment_fee_cents - s.other_cost_cents;
  END IF;

  IF o.status <> 'fulfillment_authorized' OR o.environment <> 'live' THEN
    v_code := 'order_not_open'; v_detail := 'The order is no longer open for fulfillment (it is ' || o.status || '), so the supplier was not paid.';
  ELSIF NOT COALESCE(a.auto_pay, false) OR k IS NULL OR NOT k.can_pay THEN
    v_code := 'pay_not_enabled'; v_detail := 'Automatic payment is not switched on, or not verified in the last 7 days, for this supplier. The supplier order is placed and waits for payment.';
  ELSIF c.min_profit_bps > 0 AND (s.actual_payment_fee_cents IS NULL OR s.other_cost_cents IS NULL) THEN
    v_code := 'costs_unverified'; v_detail := 'The payment fee or other cost breakdown is not confirmed. Nothing was paid to the supplier.';
  ELSIF _charge_cents > c.per_order_limit_cents THEN
    v_code := 'over_order_limit'; v_detail := 'The supplier asks ' || _charge_cents || ' cents, above the per-order limit of ' || c.per_order_limit_cents || ' cents.';
  ELSIF _charge_cents::bigint * 10000 > s.quoted_cost_cents::bigint * (10000 + c.max_cost_increase_bps)
     OR _charge_cents - s.quoted_cost_cents > c.max_cost_increase_cents THEN
    -- Both rules must hold: the increase stays within the allowed percentage AND within the allowed amount.
    v_code := 'price_increase'; v_detail := 'The supplier asks ' || _charge_cents || ' cents; checkout was priced on ' || s.quoted_cost_cents || ' cents. Allowed: up to ' || (c.max_cost_increase_bps / 100.0)::numeric(6,2) || '% and at most ' || c.max_cost_increase_cents || ' cents more.';
  ELSIF v_profit < c.min_profit_cents OR v_profit * 10000 < v_revenue * c.min_profit_bps THEN
    -- Both rules must hold: at least the minimum amount AND at least the minimum share of what the customer paid.
    v_code := 'unprofitable'; v_detail := 'Paying ' || _charge_cents || ' cents would leave ' || v_profit || ' cents of ' || v_revenue || ' cents paid for goods and shipping. Minimum: ' || c.min_profit_cents || ' cents and ' || (c.min_profit_bps / 100.0)::numeric(6,2) || '%.';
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

-- The Owner's dashboard read, now also returning the two added settings.
CREATE OR REPLACE FUNCTION public.owner_bazaar_fulfillment() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE c public.bazaar_fulfillment_control%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'owner'::public.app_role) THEN RAISE EXCEPTION 'Only the Owner can read PB Bazaar fulfillment'; END IF;
  SELECT * INTO c FROM public.bazaar_fulfillment_control WHERE id = true;
  RETURN jsonb_build_object(
    'control', jsonb_build_object('auto_enabled', c.auto_enabled, 'paused', c.paused, 'per_order_limit_cents', c.per_order_limit_cents,
      'daily_limit_cents', c.daily_limit_cents, 'max_cost_increase_bps', c.max_cost_increase_bps, 'min_profit_cents', c.min_profit_cents,
      'max_cost_increase_cents', c.max_cost_increase_cents, 'min_profit_bps', c.min_profit_bps, 'updated_at', c.updated_at),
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

-- Owner only, staff code unlocked: switch automatic buying on or off and set all six spending rules. Kept with its
-- note. A rule left empty keeps its value. The earlier four-rule step stays for the site as published today.
CREATE FUNCTION public.owner_set_bazaar_fulfillment_limits(_auto boolean, _per_order_limit_cents integer, _daily_limit_cents integer, _max_cost_increase_bps integer, _max_cost_increase_cents integer, _min_profit_cents integer, _min_profit_bps integer, _note text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE c public.bazaar_fulfillment_control%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'owner'::public.app_role) THEN RAISE EXCEPTION 'Only the Owner can change PB Bazaar fulfillment'; END IF;
  IF NOT public.staff_code_unlocked() THEN RAISE EXCEPTION 'Enter your staff authorization code to continue'; END IF;
  IF _auto IS NULL THEN RAISE EXCEPTION 'Choose on or off'; END IF;
  IF length(btrim(COALESCE(_note, ''))) < 10 THEN RAISE EXCEPTION 'Write a note of at least 10 characters'; END IF;
  IF _auto AND NOT EXISTS (SELECT 1 FROM public.bazaar_supplier_automation a WHERE a.auto_order) THEN RAISE EXCEPTION 'Switch on automatic buying for at least one verified supplier first'; END IF;
  UPDATE public.bazaar_fulfillment_control SET auto_enabled = _auto,
    per_order_limit_cents = COALESCE(_per_order_limit_cents, per_order_limit_cents), daily_limit_cents = COALESCE(_daily_limit_cents, daily_limit_cents),
    max_cost_increase_bps = COALESCE(_max_cost_increase_bps, max_cost_increase_bps), max_cost_increase_cents = COALESCE(_max_cost_increase_cents, max_cost_increase_cents),
    min_profit_cents = COALESCE(_min_profit_cents, min_profit_cents), min_profit_bps = COALESCE(_min_profit_bps, min_profit_bps),
    updated_by = auth.uid(), updated_at = now()
  WHERE id = true RETURNING * INTO c;
  INSERT INTO public.bazaar_fulfillment_control_history(action, snapshot, note, changed_by) VALUES ('settings', to_jsonb(c), btrim(_note), auth.uid());
  RETURN c.auto_enabled;
END $$;
REVOKE ALL ON FUNCTION public.owner_set_bazaar_fulfillment_limits(boolean, integer, integer, integer, integer, integer, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_set_bazaar_fulfillment_limits(boolean, integer, integer, integer, integer, integer, integer, text) TO authenticated;
