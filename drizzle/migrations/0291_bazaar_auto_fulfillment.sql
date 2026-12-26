-- PB Bazaar automatic supplier fulfillment (Owner direction, Dec 25 2026). PREPARED, NOT APPLIED.
-- Applying this changes nothing a shopper or staff member can see: automatic buying starts OFF, every supplier starts
-- OFF, and while they are off every paid order waits for manual approval exactly as it does today. It adds seven tables
-- and their functions; it replaces no live function and changes no existing row or constraint.
--
-- What the database (not the app) guarantees once it is on:
--   * one supplier order per paid order and supplier, and one supplier payment per supplier order, ever;
--   * no supplier payment while paused, above the per-order limit, above the 24-hour limit, after an unexpected price
--     increase, at a loss, for a supplier whose payment ability was not verified, or for an order that is not open;
--   * only real (live) orders are ever bought; a test order is never sent to a supplier;
--   * every refusal is kept as an exception for staff, once, until someone resolves it.

-- 1. The control: one row. Only the server reads it; only the Owner changes it.
CREATE TABLE public.bazaar_fulfillment_control (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  auto_enabled boolean NOT NULL DEFAULT false,
  paused boolean NOT NULL DEFAULT false,
  per_order_limit_cents integer NOT NULL DEFAULT 5000 CHECK (per_order_limit_cents BETWEEN 100 AND 100000),
  daily_limit_cents integer NOT NULL DEFAULT 20000 CHECK (daily_limit_cents BETWEEN 100 AND 1000000),
  max_cost_increase_bps integer NOT NULL DEFAULT 500 CHECK (max_cost_increase_bps BETWEEN 0 AND 5000),
  min_profit_cents integer NOT NULL DEFAULT 0 CHECK (min_profit_cents BETWEEN 0 AND 100000),
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (daily_limit_cents >= per_order_limit_cents)
);
INSERT INTO public.bazaar_fulfillment_control DEFAULT VALUES;

CREATE TABLE public.bazaar_fulfillment_control_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  action text NOT NULL,
  snapshot jsonb NOT NULL,
  note text NOT NULL CHECK (length(btrim(note)) >= 10),
  changed_by uuid NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Each supplier's own switches, and the checks that prove it can take orders and payment.
CREATE TABLE public.bazaar_supplier_automation (
  supplier_id uuid PRIMARY KEY REFERENCES public.bazaar_suppliers(id),
  auto_order boolean NOT NULL DEFAULT false,
  auto_pay boolean NOT NULL DEFAULT false,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (auto_order OR NOT auto_pay)
);
CREATE TABLE public.bazaar_supplier_capability_checks (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  supplier_id uuid NOT NULL REFERENCES public.bazaar_suppliers(id),
  can_order boolean NOT NULL,
  can_pay boolean NOT NULL,
  balance_cents integer,
  detail text NOT NULL CHECK (length(btrim(detail)) BETWEEN 3 AND 500),
  checked_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX bazaar_supplier_capability_checks_latest ON public.bazaar_supplier_capability_checks (supplier_id, id DESC);

-- 3. One supplier order per paid order and supplier. The stage only moves forward; "held" stops the automation for
--    that order until staff resolve it.
CREATE TABLE public.bazaar_supplier_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.bazaar_orders(id),
  supplier_id uuid NOT NULL REFERENCES public.bazaar_suppliers(id),
  reference text NOT NULL UNIQUE CHECK (reference ~ '^PB-BZR-[A-Za-z0-9-]{4,60}$'),
  stage text NOT NULL DEFAULT 'claimed' CHECK (stage IN ('claimed', 'placed', 'payment_ready', 'paid', 'shipped', 'delivered', 'canceled')),
  held_reason text,
  supplier_order_ref text,
  payment_group_ref text,
  payment_ref text,
  quoted_cost_cents integer NOT NULL CHECK (quoted_cost_cents > 0),
  expected_profit_cents integer NOT NULL,
  charge_cents integer CHECK (charge_cents > 0),
  carrier text,
  tracking_number text,
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz,
  shipped_at timestamptz,
  delivered_at timestamptz,
  UNIQUE (order_id, supplier_id)
);
CREATE INDEX bazaar_supplier_orders_work ON public.bazaar_supplier_orders (next_attempt_at) WHERE held_reason IS NULL AND stage IN ('claimed', 'placed', 'payment_ready', 'paid', 'shipped');

-- 4. Money sent to suppliers. The primary key is the supplier order, so a second payment for it cannot exist.
CREATE TABLE public.bazaar_supplier_payments (
  supplier_order_id uuid PRIMARY KEY REFERENCES public.bazaar_supplier_orders(id),
  supplier_id uuid NOT NULL REFERENCES public.bazaar_suppliers(id),
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  state text NOT NULL CHECK (state IN ('reserved', 'confirmed', 'released')),
  reserved_at timestamptz NOT NULL DEFAULT now(),
  settled_at timestamptz,
  note text
);
CREATE INDEX bazaar_supplier_payments_recent ON public.bazaar_supplier_payments (reserved_at) WHERE state IN ('reserved', 'confirmed');

-- 5. What needs a person. One open line per order and reason, so the same problem is never announced twice.
CREATE TABLE public.bazaar_fulfillment_exceptions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES public.bazaar_orders(id),
  supplier_order_id uuid REFERENCES public.bazaar_supplier_orders(id),
  code text NOT NULL CHECK (code ~ '^[a-z_]{3,40}$'),
  detail text NOT NULL CHECK (length(btrim(detail)) BETWEEN 3 AND 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  resolved_by uuid,
  resolution text
);
CREATE UNIQUE INDEX bazaar_fulfillment_exceptions_open ON public.bazaar_fulfillment_exceptions (order_id, code) WHERE resolved_at IS NULL;

ALTER TABLE public.bazaar_fulfillment_control ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bazaar_fulfillment_control_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bazaar_supplier_automation ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bazaar_supplier_capability_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bazaar_supplier_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bazaar_supplier_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bazaar_fulfillment_exceptions ENABLE ROW LEVEL SECURITY;
-- No policy anywhere: members, visitors and staff browsers read and write nothing here. The server may only read;
-- every change goes through the steps below.
REVOKE ALL ON public.bazaar_fulfillment_control, public.bazaar_fulfillment_control_history, public.bazaar_supplier_automation,
  public.bazaar_supplier_capability_checks, public.bazaar_supplier_orders, public.bazaar_supplier_payments,
  public.bazaar_fulfillment_exceptions FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.bazaar_fulfillment_control, public.bazaar_supplier_automation, public.bazaar_supplier_capability_checks,
  public.bazaar_supplier_orders, public.bazaar_supplier_payments, public.bazaar_fulfillment_exceptions TO service_role;

CREATE FUNCTION public.bazaar_fulfillment_history_locked() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN RAISE EXCEPTION 'PB Bazaar fulfillment history cannot be changed or removed'; END $$;
CREATE TRIGGER bazaar_fulfillment_control_history_locked BEFORE UPDATE OR DELETE ON public.bazaar_fulfillment_control_history
  FOR EACH ROW EXECUTE FUNCTION public.bazaar_fulfillment_history_locked();
CREATE TRIGGER bazaar_supplier_capability_checks_locked BEFORE UPDATE OR DELETE ON public.bazaar_supplier_capability_checks
  FOR EACH ROW EXECUTE FUNCTION public.bazaar_fulfillment_history_locked();

-- ---------------------------------------------------------------- internal steps (no one can call these directly)

-- Keeps one open exception per order and reason; true when it is new (so staff are told once). _hold stops the
-- automation for that supplier order until the Owner resolves it.
CREATE FUNCTION public.bazaar_fulfillment_note_exception(_order_id uuid, _supplier_order_id uuid, _code text, _detail text, _hold boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_new boolean := false;
BEGIN
  INSERT INTO public.bazaar_fulfillment_exceptions(order_id, supplier_order_id, code, detail)
  VALUES (_order_id, _supplier_order_id, _code, left(btrim(_detail), 500))
  ON CONFLICT (order_id, code) WHERE resolved_at IS NULL DO NOTHING;
  v_new := FOUND;
  IF _hold AND _supplier_order_id IS NOT NULL THEN
    UPDATE public.bazaar_supplier_orders SET held_reason = _code, updated_at = now() WHERE id = _supplier_order_id AND held_reason IS NULL;
  END IF;
  RETURN v_new;
END $$;
REVOKE ALL ON FUNCTION public.bazaar_fulfillment_note_exception(uuid, uuid, text, text, boolean) FROM PUBLIC, anon, authenticated, service_role;

-- The latest check of a supplier, if it is recent enough to rely on (7 days).
CREATE FUNCTION public.bazaar_supplier_capability(_supplier_id uuid) RETURNS public.bazaar_supplier_capability_checks
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT c FROM public.bazaar_supplier_capability_checks c
  WHERE c.supplier_id = _supplier_id AND c.checked_at > now() - interval '7 days' ORDER BY c.id DESC LIMIT 1 $$;
REVOKE ALL ON FUNCTION public.bazaar_supplier_capability(uuid) FROM PUBLIC, anon, authenticated, service_role;

-- Is this customer order still one a supplier may be ordered from and paid for? It is not once it is cancelled, or
-- once a refund is under way or done. The order is locked while this is decided, so a refund cannot slip in between.
CREATE FUNCTION public.bazaar_auto_order_open(_order_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE o public.bazaar_orders%ROWTYPE;
BEGIN
  SELECT * INTO o FROM public.bazaar_orders WHERE id = _order_id FOR UPDATE;
  RETURN FOUND AND o.environment = 'live' AND o.status = 'fulfillment_authorized'
    AND NOT EXISTS (SELECT 1 FROM public.bazaar_order_refunds r WHERE r.order_id = _order_id AND r.state IN ('requested', 'confirmed'));
END $$;
REVOKE ALL ON FUNCTION public.bazaar_auto_order_open(uuid) FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------- server steps (the app's backend only)

-- Is automatic buying running right now?
CREATE FUNCTION public.bazaar_fulfillment_running() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE((SELECT c.auto_enabled AND NOT c.paused FROM public.bazaar_fulfillment_control c WHERE c.id = true), false) $$;
REVOKE ALL ON FUNCTION public.bazaar_fulfillment_running() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bazaar_fulfillment_running() TO service_role;

-- The result of asking a supplier whether it can take our orders and our payment. Kept forever.
CREATE FUNCTION public.bazaar_record_supplier_capability(_supplier_id uuid, _can_order boolean, _can_pay boolean, _balance_cents integer, _detail text) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_id bigint;
BEGIN
  INSERT INTO public.bazaar_supplier_capability_checks(supplier_id, can_order, can_pay, balance_cents, detail)
  VALUES (_supplier_id, COALESCE(_can_order, false), COALESCE(_can_pay, false) AND COALESCE(_can_order, false), _balance_cents, left(btrim(_detail), 500))
  RETURNING id INTO v_id;
  -- A supplier that can no longer take orders or payment is switched off at once; it is never switched on from here.
  UPDATE public.bazaar_supplier_automation a
    SET auto_pay = a.auto_pay AND COALESCE(_can_pay, false) AND COALESCE(_can_order, false), auto_order = a.auto_order AND COALESCE(_can_order, false), updated_at = now()
    WHERE a.supplier_id = _supplier_id AND (a.auto_order OR a.auto_pay) AND NOT (COALESCE(_can_order, false) AND (COALESCE(_can_pay, false) OR NOT a.auto_pay));
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.bazaar_record_supplier_capability(uuid, boolean, boolean, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bazaar_record_supplier_capability(uuid, boolean, boolean, integer, text) TO service_role;

-- Takes one paid order into automatic fulfillment, once. Answers:
--   claimed | already_claimed | off | test_order | not_waiting | not_found | mixed_suppliers | supplier_not_automatic | no_cost_record
-- A refused order stays exactly where it is today: waiting for manual approval.
CREATE FUNCTION public.bazaar_auto_claim(_order_id uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE o public.bazaar_orders%ROWTYPE; v_priv public.bazaar_order_private_details%ROWTYPE;
  v_suppliers integer; v_supplier uuid; v_unassigned integer; v_auto boolean;
BEGIN
  IF NOT public.bazaar_fulfillment_running() THEN RETURN 'off'; END IF;
  SELECT * INTO o FROM public.bazaar_orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF o.environment <> 'live' THEN RETURN 'test_order'; END IF;
  IF EXISTS (SELECT 1 FROM public.bazaar_supplier_orders s WHERE s.order_id = _order_id) THEN RETURN 'already_claimed'; END IF;
  IF o.status <> 'awaiting_fulfillment_approval' OR o.paid_at IS NULL THEN RETURN 'not_waiting'; END IF;

  SELECT count(DISTINCT f.supplier_id), count(*) FILTER (WHERE f.supplier_id IS NULL OR f.status <> 'awaiting_admin_authorization')
    INTO v_suppliers, v_unassigned
  FROM public.bazaar_order_items i LEFT JOIN public.bazaar_order_item_fulfillments f ON f.order_item_id = i.id
  WHERE i.order_id = _order_id;
  IF v_suppliers <> 1 OR v_unassigned > 0 THEN
    PERFORM public.bazaar_fulfillment_note_exception(_order_id, NULL, 'mixed_suppliers', 'This order has items from more than one supplier, or an item without a supplier. It needs manual approval.', false);
    RETURN 'mixed_suppliers';
  END IF;
  SELECT f.supplier_id INTO v_supplier FROM public.bazaar_order_items i JOIN public.bazaar_order_item_fulfillments f ON f.order_item_id = i.id
    WHERE i.order_id = _order_id LIMIT 1;
  SELECT a.auto_order INTO v_auto FROM public.bazaar_supplier_automation a WHERE a.supplier_id = v_supplier;
  IF NOT COALESCE(v_auto, false) THEN
    PERFORM public.bazaar_fulfillment_note_exception(_order_id, NULL, 'supplier_not_automatic', 'Automatic buying is not switched on for this order''s supplier. It needs manual approval.', false);
    RETURN 'supplier_not_automatic';
  END IF;
  SELECT * INTO v_priv FROM public.bazaar_order_private_details WHERE order_id = _order_id;
  IF NOT FOUND OR COALESCE(v_priv.landed_cost_cents, 0) <= 0 OR v_priv.profit_cents IS NULL THEN
    PERFORM public.bazaar_fulfillment_note_exception(_order_id, NULL, 'no_cost_record', 'The supplier cost recorded at checkout is missing, so the price cannot be re-checked. It needs manual approval.', false);
    RETURN 'no_cost_record';
  END IF;

  INSERT INTO public.bazaar_supplier_orders(order_id, supplier_id, reference, quoted_cost_cents, expected_profit_cents)
  VALUES (_order_id, v_supplier, 'PB-BZR-' || o.order_number, v_priv.landed_cost_cents, v_priv.profit_cents);
  UPDATE public.bazaar_order_item_fulfillments SET status = 'authorized', authorized_at = now(), updated_at = now()
    WHERE order_item_id IN (SELECT id FROM public.bazaar_order_items WHERE order_id = _order_id) AND status = 'awaiting_admin_authorization';
  UPDATE public.bazaar_orders SET status = 'fulfillment_authorized', updated_at = now() WHERE id = _order_id;
  RETURN 'claimed';
END $$;
REVOKE ALL ON FUNCTION public.bazaar_auto_claim(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bazaar_auto_claim(uuid) TO service_role;

-- Asked immediately before an order is sent to a supplier. Answers ok only while automatic buying is running and the
-- customer's order is still open; a cancelled or refunded order is held and never sent. Answers: ok | off | order_not_open
CREATE FUNCTION public.bazaar_auto_begin_place(_supplier_order_id uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE s public.bazaar_supplier_orders%ROWTYPE;
BEGIN
  SELECT * INTO s FROM public.bazaar_supplier_orders WHERE id = _supplier_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'SUPPLIER_ORDER_NOT_FOUND'; END IF;
  IF s.held_reason IS NOT NULL OR s.stage <> 'claimed' THEN RETURN 'order_not_open'; END IF;
  IF NOT public.bazaar_fulfillment_running() THEN RETURN 'off'; END IF;
  IF NOT public.bazaar_auto_order_open(s.order_id) THEN
    PERFORM public.bazaar_fulfillment_note_exception(s.order_id, s.id, 'order_not_open', 'The customer''s order was cancelled or refunded before the supplier order was placed. Nothing was ordered.', true);
    RETURN 'order_not_open';
  END IF;
  RETURN 'ok';
END $$;
REVOKE ALL ON FUNCTION public.bazaar_auto_begin_place(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bazaar_auto_begin_place(uuid) TO service_role;

-- The supplier accepted the order (not yet paid). Safe to repeat.
CREATE FUNCTION public.bazaar_auto_placed(_supplier_order_id uuid, _supplier_order_ref text, _payment_group_ref text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE s public.bazaar_supplier_orders%ROWTYPE;
BEGIN
  IF length(btrim(COALESCE(_supplier_order_ref, ''))) < 2 THEN RAISE EXCEPTION 'SUPPLIER_REF_REQUIRED'; END IF;
  SELECT * INTO s FROM public.bazaar_supplier_orders WHERE id = _supplier_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'SUPPLIER_ORDER_NOT_FOUND'; END IF;
  IF s.supplier_order_ref IS NOT NULL AND s.supplier_order_ref <> btrim(_supplier_order_ref) THEN RAISE EXCEPTION 'SUPPLIER_REF_MISMATCH: a different supplier order is already recorded'; END IF;
  UPDATE public.bazaar_supplier_orders
    SET supplier_order_ref = btrim(_supplier_order_ref), payment_group_ref = COALESCE(NULLIF(btrim(_payment_group_ref), ''), payment_group_ref),
        stage = CASE WHEN stage = 'claimed' THEN 'placed' ELSE stage END, last_error = NULL, updated_at = now()
    WHERE id = _supplier_order_id;
  UPDATE public.bazaar_order_item_fulfillments SET supplier_order_ref = btrim(_supplier_order_ref), status = CASE WHEN status = 'authorized' THEN 'submitted' ELSE status END, updated_at = now()
    WHERE order_item_id IN (SELECT id FROM public.bazaar_order_items WHERE order_id = s.order_id);
  RETURN 'placed';
END $$;
REVOKE ALL ON FUNCTION public.bazaar_auto_placed(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bazaar_auto_placed(uuid, text, text) TO service_role;

-- Asks to spend: the amount the supplier says it will charge. Answers:
--   reserved          the server may pay exactly this amount, once
--   already_reserved  a payment was already started and its outcome is not known: check with the supplier, never pay again blind
--   already_paid
--   off | order_not_open | pay_not_enabled | over_order_limit | over_daily_limit | price_increase | unprofitable | amount_changed
CREATE FUNCTION public.bazaar_auto_reserve_payment(_supplier_order_id uuid, _charge_cents integer, _payment_ref text) RETURNS text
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
REVOKE ALL ON FUNCTION public.bazaar_auto_reserve_payment(uuid, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bazaar_auto_reserve_payment(uuid, integer, text) TO service_role;

-- The supplier confirmed it was paid. Safe to repeat.
CREATE FUNCTION public.bazaar_auto_payment_confirmed(_supplier_order_id uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE s public.bazaar_supplier_orders%ROWTYPE;
BEGIN
  SELECT * INTO s FROM public.bazaar_supplier_orders WHERE id = _supplier_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'SUPPLIER_ORDER_NOT_FOUND'; END IF;
  IF s.stage IN ('paid', 'shipped', 'delivered') THEN RETURN 'already_paid'; END IF;
  UPDATE public.bazaar_supplier_payments SET state = 'confirmed', settled_at = now() WHERE supplier_order_id = _supplier_order_id AND state = 'reserved';
  IF NOT FOUND THEN RAISE EXCEPTION 'NO_RESERVED_PAYMENT: nothing was reserved for this supplier order'; END IF;
  UPDATE public.bazaar_supplier_orders SET stage = 'paid', paid_at = now(), last_error = NULL, next_attempt_at = now(), updated_at = now() WHERE id = _supplier_order_id;
  RETURN 'paid';
END $$;
REVOKE ALL ON FUNCTION public.bazaar_auto_payment_confirmed(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bazaar_auto_payment_confirmed(uuid) TO service_role;

-- The supplier definitely did not take the money (for example: not enough balance). The reservation is given back
-- and staff are told once. Never call this when the outcome is unknown.
CREATE FUNCTION public.bazaar_auto_payment_refused(_supplier_order_id uuid, _code text, _detail text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE s public.bazaar_supplier_orders%ROWTYPE;
BEGIN
  SELECT * INTO s FROM public.bazaar_supplier_orders WHERE id = _supplier_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'SUPPLIER_ORDER_NOT_FOUND'; END IF;
  UPDATE public.bazaar_supplier_payments SET state = 'released', settled_at = now(), note = left(btrim(_detail), 300) WHERE supplier_order_id = _supplier_order_id AND state = 'reserved';
  RETURN public.bazaar_fulfillment_note_exception(s.order_id, s.id, _code, _detail, true);
END $$;
REVOKE ALL ON FUNCTION public.bazaar_auto_payment_refused(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bazaar_auto_payment_refused(uuid, text, text) TO service_role;

-- The supplier shipped: the customer's order is marked shipped with the tracking number and the customer is told.
CREATE FUNCTION public.bazaar_auto_shipped(_supplier_order_id uuid, _carrier text, _tracking text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE s public.bazaar_supplier_orders%ROWTYPE; o public.bazaar_orders%ROWTYPE;
BEGIN
  SELECT * INTO s FROM public.bazaar_supplier_orders WHERE id = _supplier_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'SUPPLIER_ORDER_NOT_FOUND'; END IF;
  IF s.stage IN ('shipped', 'delivered') THEN RETURN 'already_shipped'; END IF;
  IF s.stage <> 'paid' THEN RAISE EXCEPTION 'NOT_PAID: only a paid supplier order can ship (it is %)', s.stage; END IF;
  SELECT * INTO o FROM public.bazaar_orders WHERE id = s.order_id FOR UPDATE;
  UPDATE public.bazaar_supplier_orders SET stage = 'shipped', carrier = btrim(_carrier), tracking_number = btrim(_tracking), shipped_at = now(), last_error = NULL, next_attempt_at = now() + interval '6 hours', updated_at = now() WHERE id = s.id;
  IF o.status <> 'fulfillment_authorized' THEN RETURN 'order_not_open'; END IF;
  INSERT INTO public.bazaar_order_shipments(order_id, carrier, tracking_number, shipped_by)
  VALUES (o.id, btrim(_carrier), btrim(_tracking), '00000000-0000-0000-0000-000000000000') ON CONFLICT (order_id) DO NOTHING;
  UPDATE public.bazaar_order_item_fulfillments SET status = 'fulfilled', updated_at = now()
    WHERE order_item_id IN (SELECT id FROM public.bazaar_order_items WHERE order_id = o.id) AND status IN ('authorized', 'submitted');
  UPDATE public.bazaar_orders SET status = 'shipped', updated_at = now() WHERE id = o.id;
  BEGIN
    PERFORM public.notify_user(_user_id => o.buyer_id, _type => 'order', _category => 'orders',
      _body => 'Your PB Bazaar order ' || o.order_number || ' has shipped with ' || btrim(_carrier) || ' (tracking ' || btrim(_tracking) || ').', _link => '/bazaar/orders/' || o.id::text);
  EXCEPTION WHEN OTHERS THEN NULL; END;
  RETURN 'shipped';
END $$;
REVOKE ALL ON FUNCTION public.bazaar_auto_shipped(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bazaar_auto_shipped(uuid, text, text) TO service_role;

CREATE FUNCTION public.bazaar_auto_delivered(_supplier_order_id uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE s public.bazaar_supplier_orders%ROWTYPE; o public.bazaar_orders%ROWTYPE;
BEGIN
  SELECT * INTO s FROM public.bazaar_supplier_orders WHERE id = _supplier_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'SUPPLIER_ORDER_NOT_FOUND'; END IF;
  IF s.stage = 'delivered' THEN RETURN 'already_delivered'; END IF;
  IF s.stage <> 'shipped' THEN RAISE EXCEPTION 'NOT_SHIPPED'; END IF;
  SELECT * INTO o FROM public.bazaar_orders WHERE id = s.order_id FOR UPDATE;
  UPDATE public.bazaar_supplier_orders SET stage = 'delivered', delivered_at = now(), updated_at = now() WHERE id = s.id;
  IF o.status <> 'shipped' THEN RETURN 'order_not_open'; END IF;
  UPDATE public.bazaar_order_shipments SET delivered_at = now() WHERE order_id = o.id AND delivered_at IS NULL;
  UPDATE public.bazaar_orders SET status = 'delivered', updated_at = now() WHERE id = o.id;
  BEGIN
    PERFORM public.notify_user(_user_id => o.buyer_id, _type => 'order', _category => 'orders',
      _body => 'Your PB Bazaar order ' || o.order_number || ' was delivered.', _link => '/bazaar/orders/' || o.id::text);
  EXCEPTION WHEN OTHERS THEN NULL; END;
  RETURN 'delivered';
END $$;
REVOKE ALL ON FUNCTION public.bazaar_auto_delivered(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bazaar_auto_delivered(uuid) TO service_role;

-- A try that did not finish (supplier slow or unreachable): counted, and tried again later. After 8 tries staff are told.
CREATE FUNCTION public.bazaar_auto_attempt_failed(_supplier_order_id uuid, _error text, _retry_minutes integer) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE s public.bazaar_supplier_orders%ROWTYPE;
BEGIN
  UPDATE public.bazaar_supplier_orders SET attempts = attempts + 1, last_error = left(btrim(_error), 300),
    next_attempt_at = now() + make_interval(mins => LEAST(GREATEST(COALESCE(_retry_minutes, 5), 1), 720)), updated_at = now()
    WHERE id = _supplier_order_id RETURNING * INTO s;
  IF NOT FOUND THEN RAISE EXCEPTION 'SUPPLIER_ORDER_NOT_FOUND'; END IF;
  IF s.attempts >= 8 AND s.stage IN ('claimed', 'placed', 'payment_ready') THEN
    RETURN public.bazaar_fulfillment_note_exception(s.order_id, s.id, 'fulfillment_failed', 'The supplier could not be reached after ' || s.attempts || ' tries: ' || left(btrim(_error), 200), true);
  END IF;
  RETURN false;
END $$;
REVOKE ALL ON FUNCTION public.bazaar_auto_attempt_failed(uuid, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bazaar_auto_attempt_failed(uuid, text, integer) TO service_role;

-- Nothing to do yet (the supplier has not shipped or the carrier has not delivered): look again later. Not a failure.
CREATE FUNCTION public.bazaar_auto_wait(_supplier_order_id uuid, _minutes integer) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.bazaar_supplier_orders SET next_attempt_at = now() + make_interval(mins => LEAST(GREATEST(COALESCE(_minutes, 60), 1), 1440)), updated_at = now()
  WHERE id = _supplier_order_id $$;
REVOKE ALL ON FUNCTION public.bazaar_auto_wait(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bazaar_auto_wait(uuid, integer) TO service_role;

-- The server found something a person must look at (stock gone, the supplier refused the order, ...).
CREATE FUNCTION public.bazaar_auto_exception(_supplier_order_id uuid, _code text, _detail text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE s public.bazaar_supplier_orders%ROWTYPE;
BEGIN
  SELECT * INTO s FROM public.bazaar_supplier_orders WHERE id = _supplier_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'SUPPLIER_ORDER_NOT_FOUND'; END IF;
  RETURN public.bazaar_fulfillment_note_exception(s.order_id, s.id, _code, _detail, true);
END $$;
REVOKE ALL ON FUNCTION public.bazaar_auto_exception(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bazaar_auto_exception(uuid, text, text) TO service_role;

-- ---------------------------------------------------------------- Owner steps

-- Owner only: everything on the Owner's fulfillment dashboard. Real orders only; test orders are never counted.
CREATE FUNCTION public.owner_bazaar_fulfillment() RETURNS jsonb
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
REVOKE ALL ON FUNCTION public.owner_bazaar_fulfillment() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_bazaar_fulfillment() TO authenticated;

-- Owner only, staff code unlocked: switch automatic buying on or off and set the spending rules. Kept with its note.
-- It cannot be switched on before at least one supplier has automatic buying on.
CREATE FUNCTION public.owner_set_bazaar_fulfillment(_auto boolean, _per_order_limit_cents integer, _daily_limit_cents integer, _max_cost_increase_bps integer, _min_profit_cents integer, _note text) RETURNS boolean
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
    max_cost_increase_bps = COALESCE(_max_cost_increase_bps, max_cost_increase_bps), min_profit_cents = COALESCE(_min_profit_cents, min_profit_cents),
    updated_by = auth.uid(), updated_at = now()
  WHERE id = true RETURNING * INTO c;
  INSERT INTO public.bazaar_fulfillment_control_history(action, snapshot, note, changed_by) VALUES ('settings', to_jsonb(c), btrim(_note), auth.uid());
  RETURN c.auto_enabled;
END $$;
REVOKE ALL ON FUNCTION public.owner_set_bazaar_fulfillment(boolean, integer, integer, integer, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_set_bazaar_fulfillment(boolean, integer, integer, integer, integer, text) TO authenticated;

-- Owner only: the emergency pause. Pausing needs no staff code, so it is always one step; resuming does.
CREATE FUNCTION public.owner_pause_bazaar_fulfillment(_paused boolean, _note text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE c public.bazaar_fulfillment_control%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'owner'::public.app_role) THEN RAISE EXCEPTION 'Only the Owner can pause PB Bazaar fulfillment'; END IF;
  IF _paused IS NULL THEN RAISE EXCEPTION 'Choose pause or resume'; END IF;
  IF NOT _paused AND NOT public.staff_code_unlocked() THEN RAISE EXCEPTION 'Enter your staff authorization code to continue'; END IF;
  IF length(btrim(COALESCE(_note, ''))) < 10 THEN RAISE EXCEPTION 'Write a note of at least 10 characters'; END IF;
  UPDATE public.bazaar_fulfillment_control SET paused = _paused, updated_by = auth.uid(), updated_at = now() WHERE id = true RETURNING * INTO c;
  INSERT INTO public.bazaar_fulfillment_control_history(action, snapshot, note, changed_by) VALUES (CASE WHEN _paused THEN 'pause' ELSE 'resume' END, to_jsonb(c), btrim(_note), auth.uid());
  RETURN c.paused;
END $$;
REVOKE ALL ON FUNCTION public.owner_pause_bazaar_fulfillment(boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_pause_bazaar_fulfillment(boolean, text) TO authenticated;

-- Owner only, staff code unlocked: a supplier's automatic buying and automatic paying. Switching either on needs a
-- check from the last 7 days that proved it; switching off is always allowed.
CREATE FUNCTION public.owner_set_bazaar_supplier_automation(_supplier_id uuid, _auto_order boolean, _auto_pay boolean, _note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE k public.bazaar_supplier_capability_checks; a public.bazaar_supplier_automation%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'owner'::public.app_role) THEN RAISE EXCEPTION 'Only the Owner can change supplier automation'; END IF;
  IF NOT public.staff_code_unlocked() THEN RAISE EXCEPTION 'Enter your staff authorization code to continue'; END IF;
  IF _auto_order IS NULL OR _auto_pay IS NULL THEN RAISE EXCEPTION 'Choose on or off'; END IF;
  IF length(btrim(COALESCE(_note, ''))) < 10 THEN RAISE EXCEPTION 'Write a note of at least 10 characters'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.bazaar_suppliers s WHERE s.id = _supplier_id AND NOT s.is_demo AND s.status = 'connected') THEN RAISE EXCEPTION 'This supplier is not connected'; END IF;
  IF _auto_pay AND NOT _auto_order THEN RAISE EXCEPTION 'Automatic paying needs automatic buying'; END IF;
  k := public.bazaar_supplier_capability(_supplier_id);
  IF _auto_order AND (k IS NULL OR NOT k.can_order) THEN RAISE EXCEPTION 'This supplier has not been verified for automatic buying in the last 7 days'; END IF;
  IF _auto_pay AND (k IS NULL OR NOT k.can_pay) THEN RAISE EXCEPTION 'This supplier has not been verified for automatic paying in the last 7 days'; END IF;
  INSERT INTO public.bazaar_supplier_automation(supplier_id, auto_order, auto_pay, updated_by) VALUES (_supplier_id, _auto_order, _auto_pay, auth.uid())
  ON CONFLICT (supplier_id) DO UPDATE SET auto_order = EXCLUDED.auto_order, auto_pay = EXCLUDED.auto_pay, updated_by = EXCLUDED.updated_by, updated_at = now()
  RETURNING * INTO a;
  INSERT INTO public.bazaar_fulfillment_control_history(action, snapshot, note, changed_by) VALUES ('supplier', to_jsonb(a), btrim(_note), auth.uid());
  RETURN to_jsonb(a);
END $$;
REVOKE ALL ON FUNCTION public.owner_set_bazaar_supplier_automation(uuid, boolean, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_set_bazaar_supplier_automation(uuid, boolean, boolean, text) TO authenticated;

-- Owner only: close an exception. With _retry the automation picks the order up again from where it stopped;
-- without it the order stays with staff to finish by hand.
CREATE FUNCTION public.owner_resolve_bazaar_exception(_exception_id bigint, _note text, _retry boolean) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE e public.bazaar_fulfillment_exceptions%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'owner'::public.app_role) THEN RAISE EXCEPTION 'Only the Owner can resolve a fulfillment exception'; END IF;
  IF length(btrim(COALESCE(_note, ''))) < 10 THEN RAISE EXCEPTION 'Write a note of at least 10 characters'; END IF;
  SELECT * INTO e FROM public.bazaar_fulfillment_exceptions WHERE id = _exception_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Exception not found'; END IF;
  IF e.resolved_at IS NOT NULL THEN RETURN 'already_resolved'; END IF;
  UPDATE public.bazaar_fulfillment_exceptions SET resolved_at = now(), resolved_by = auth.uid(), resolution = btrim(_note) WHERE id = _exception_id;
  IF COALESCE(_retry, false) AND e.supplier_order_id IS NOT NULL THEN
    UPDATE public.bazaar_supplier_orders SET held_reason = NULL, attempts = 0, next_attempt_at = now(), updated_at = now()
      WHERE id = e.supplier_order_id AND held_reason = e.code;
    RETURN 'resolved_retry';
  END IF;
  RETURN 'resolved';
END $$;
REVOKE ALL ON FUNCTION public.owner_resolve_bazaar_exception(bigint, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_resolve_bazaar_exception(bigint, text, boolean) TO authenticated;
