-- Local pickup handover codes. Additive only: one new service-only table and three service-only functions.
-- No existing table, column, policy or function is changed. A row here is what makes an order a pickup order.
CREATE TABLE IF NOT EXISTS public.order_pickup_handoffs (
  order_id uuid PRIMARY KEY REFERENCES public.orders(id) ON DELETE RESTRICT,
  code text NOT NULL CHECK (code ~ '^[0-9]{6}$'),
  failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until timestamptz,
  picked_up_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.order_pickup_handoffs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_pickup_handoffs FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.order_pickup_handoffs TO service_role;
-- No policies on purpose: browsers never read this table, so a seller can never read the buyer's code.

-- Called by trusted checkout code when the buyer chose local pickup. Repeat calls keep the first code.
CREATE OR REPLACE FUNCTION public.register_pickup_order(_order_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE o public.orders%ROWTYPE; _new boolean;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'order not found'; END IF;
  IF o.status IN ('cancelled','refunded') THEN RAISE EXCEPTION 'order is closed'; END IF;
  IF o.tracking_number IS NOT NULL OR o.label_transaction_id IS NOT NULL OR o.envelope_mailed_at IS NOT NULL
     OR o.shipped_at IS NOT NULL OR o.delivered_at IS NOT NULL THEN
    RAISE EXCEPTION 'order already has shipping'; END IF;
  INSERT INTO public.order_pickup_handoffs(order_id, code)
  VALUES (o.id, lpad(((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint) % 1000000)::text, 6, '0'))
  ON CONFLICT (order_id) DO NOTHING;
  GET DIAGNOSTICS _new = ROW_COUNT;
  RETURN jsonb_build_object('already', NOT _new);
END $function$;

-- What one member may know about their own pickup orders. The code goes to the buyer only, and only while it is usable.
CREATE OR REPLACE FUNCTION public.pickup_handoff_status(_user uuid, _order_ids uuid[])
RETURNS TABLE(order_id uuid, role text, code text, picked_up_at timestamptz, locked_until timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT h.order_id,
         CASE WHEN o.buyer_id = _user THEN 'buyer' ELSE 'seller' END,
         CASE WHEN o.buyer_id = _user AND h.picked_up_at IS NULL AND o.payment_status = 'paid'
                   AND COALESCE(o.refunded_amount,0) = 0 AND o.status NOT IN ('cancelled','refunded')
              THEN h.code END,
         h.picked_up_at,
         CASE WHEN h.locked_until > now() THEN h.locked_until END
  FROM public.order_pickup_handoffs h JOIN public.orders o ON o.id = h.order_id
  WHERE _user IS NOT NULL AND h.order_id = ANY(_order_ids) AND (o.buyer_id = _user OR o.seller_id = _user)
$function$;

-- Seller enters the buyer's code. A wrong code is counted (never raised, so the count is kept);
-- five wrong codes lock the order for 15 minutes. The right code completes the order exactly once.
CREATE OR REPLACE FUNCTION public.confirm_pickup_handoff(_order_id uuid, _seller uuid, _code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE o public.orders%ROWTYPE; h public.order_pickup_handoffs%ROWTYPE; _tries int; _release timestamptz;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND OR o.seller_id IS DISTINCT FROM _seller THEN RAISE EXCEPTION 'order not found'; END IF;
  SELECT * INTO h FROM public.order_pickup_handoffs WHERE order_id = o.id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'order is not a local pickup'; END IF;
  IF h.picked_up_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', true, 'already', true, 'picked_up_at', h.picked_up_at);
  END IF;
  IF o.payment_status <> 'paid' OR COALESCE(o.refunded_amount,0) > 0 OR o.status IN ('cancelled','refunded') THEN
    RAISE EXCEPTION 'order is not paid'; END IF;
  IF h.locked_until IS NOT NULL AND h.locked_until > now() THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'locked', 'locked_until', h.locked_until);
  END IF;
  IF _code IS NULL OR _code !~ '^[0-9]{6}$' OR _code <> h.code THEN
    _tries := h.failed_attempts + 1;
    IF _tries >= 5 THEN
      UPDATE public.order_pickup_handoffs SET failed_attempts = 0, locked_until = now() + interval '15 minutes' WHERE order_id = o.id;
      PERFORM public.notify_user(_user_id => o.buyer_id, _type => 'order', _category => 'marketplace',
        _body => 'The wrong pickup code was entered 5 times for "' || COALESCE(o.title,'item') || '". Only share your code in person, when you have the item.',
        _link => '/orders');
      RETURN jsonb_build_object('ok', false, 'reason', 'locked', 'locked_until', now() + interval '15 minutes');
    END IF;
    UPDATE public.order_pickup_handoffs SET failed_attempts = _tries WHERE order_id = o.id;
    RETURN jsonb_build_object('ok', false, 'reason', 'wrong_code', 'attempts_left', 5 - _tries);
  END IF;
  -- PAYOUT RULE (owner, Dec 10 2026): four-hour countdown from the server-recorded handover; tiers, reserves and holds unchanged.
  _release := now() + interval '4 hours';
  UPDATE public.order_pickup_handoffs SET picked_up_at = now(), failed_attempts = 0, locked_until = NULL WHERE order_id = o.id;
  UPDATE public.orders SET buyer_received_at = now(), delivered_at = COALESCE(delivered_at, now()),
    status = 'delivered', shipping_status = 'delivered',
    payout_eligible_at = _release
  WHERE id = o.id;
  INSERT INTO public.shipment_events(order_id, shipping_status, source, message)
  VALUES (o.id, 'delivered', 'pickup_code', 'Handed over in person with the buyer''s pickup code');
  INSERT INTO public.payout_ledger_events(seller_id, order_id, event, amount_cents, reason, details)
  VALUES (o.seller_id, o.id, 'release_scheduled', round(COALESCE(o.seller_payout_amount,0)*100)::bigint,
          'pickup_code_confirmed', jsonb_build_object('release_at', _release));
  -- New sellers' first deliveries are screened exactly as for shipped orders (no tracking means manual review).
  PERFORM public.screen_new_seller_delivery(o.id);
  PERFORM public.notify_user(_user_id => o.buyer_id, _type => 'order', _category => 'marketplace',
    _body => 'Pickup complete for "' || COALESCE(o.title,'item') || '". If you did not collect it, report a problem now.', _link => '/orders');
  PERFORM public.notify_user(_user_id => o.seller_id, _type => 'order', _category => 'marketplace',
    _body => 'Pickup confirmed for "' || COALESCE(o.title,'item') || '".', _link => '/payouts');
  RETURN jsonb_build_object('ok', true, 'already', false, 'picked_up_at', now());
END $function$;

REVOKE ALL ON FUNCTION public.register_pickup_order(uuid), public.pickup_handoff_status(uuid, uuid[]), public.confirm_pickup_handoff(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_pickup_order(uuid), public.pickup_handoff_status(uuid, uuid[]), public.confirm_pickup_handoff(uuid, uuid, text) TO service_role;
