ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS label_transaction_id text,
  ADD COLUMN IF NOT EXISTS label_refund_status text,
  ADD COLUMN IF NOT EXISTS label_refund_requested_at timestamptz,
  ADD COLUMN IF NOT EXISTS parcel_weight_oz numeric,
  ADD COLUMN IF NOT EXISTS parcel_dims jsonb,
  ADD COLUMN IF NOT EXISTS signature_required boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS signature_waived boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS shipment_insured_cents integer,
  ADD COLUMN IF NOT EXISTS ship_address_validated_at timestamptz;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS allow_signature_waiver boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.shippo_webhook_events (
  event_key text PRIMARY KEY,
  order_id uuid,
  tracking_status text,
  received_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.shippo_webhook_events TO service_role;
ALTER TABLE public.shippo_webhook_events ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.shipping_status_rank(_s shipping_status)
RETURNS int LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE _s WHEN 'pending_shipment' THEN 0 WHEN 'label_created' THEN 1 WHEN 'shipped' THEN 2
    WHEN 'in_transit' THEN 3 WHEN 'delivered' THEN 4 ELSE NULL END $$;

CREATE OR REPLACE FUNCTION public.set_order_shipping_status(_order_id uuid, _status shipping_status, _source text DEFAULT 'system'::text, _tracking_status text DEFAULT NULL::text, _location text DEFAULT NULL::text, _message text DEFAULT NULL::text, _raw jsonb DEFAULT NULL::jsonb)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  o public.orders%ROWTYPE;
  _carrier boolean := (_source LIKE 'shippo%' OR _source LIKE 'carrier%');
  _newly_delivered boolean;
  _cur int; _new int;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'order not found %', _order_id; END IF;

  INSERT INTO public.shipment_events(order_id, shipping_status, source, tracking_status, location, message, raw)
  VALUES (_order_id, _status, _source, _tracking_status, _location, _message, _raw);

  -- Carrier updates never move an order backwards (late/replayed scans are logged only).
  IF _carrier THEN
    _cur := public.shipping_status_rank(o.shipping_status);
    _new := public.shipping_status_rank(_status);
    IF _cur IS NOT NULL AND _new IS NOT NULL AND _new < _cur THEN RETURN; END IF;
    IF o.shipping_status IN ('returned','lost_package') AND _status <> 'delivered' THEN RETURN; END IF;
    IF o.shipping_status = 'delivered' AND _status = 'delivery_failed' THEN RETURN; END IF;
  END IF;

  _newly_delivered := _status = 'delivered' AND _carrier AND o.carrier_delivered_at IS NULL
                      AND o.payment_status = 'paid' AND COALESCE(o.refunded_amount,0) = 0;

  UPDATE public.orders SET
    shipping_status = _status,
    first_scan_at = CASE WHEN first_scan_at IS NULL AND _status IN ('shipped','in_transit','delivered') THEN now() ELSE first_scan_at END,
    shipped_at = CASE WHEN shipped_at IS NULL AND _status IN ('shipped','in_transit','delivered') THEN now() ELSE shipped_at END,
    delivered_at = CASE WHEN delivered_at IS NULL AND _status = 'delivered' THEN now() ELSE delivered_at END,
    carrier_delivered_at = CASE WHEN _newly_delivered THEN now() ELSE carrier_delivered_at END,
    lost_marked_at = CASE WHEN lost_marked_at IS NULL AND _status = 'lost_package' THEN now() ELSE lost_marked_at END,
    status = CASE WHEN _status = 'delivered' THEN 'delivered'
                  WHEN _status IN ('shipped','in_transit') THEN 'shipped' ELSE status END,
    payout_eligible_at = CASE
      WHEN _newly_delivered THEN now() + interval '4 hours'
      WHEN _status IN ('lost_package','returned','delivery_failed') THEN NULL
      ELSE payout_eligible_at END
  WHERE id = _order_id;

  IF _status IN ('lost_package','returned','delivery_failed') AND o.payout_eligible_at IS NOT NULL THEN
    INSERT INTO public.payout_ledger_events(seller_id, order_id, event, reason, details)
    VALUES (o.seller_id, o.id, 'hold_placed', 'delivery_investigation', jsonb_build_object('carrier_status', _status));
  END IF;

  IF _newly_delivered THEN
    INSERT INTO public.payout_ledger_events(seller_id, order_id, event, amount_cents, reason, details)
    VALUES (o.seller_id, o.id, 'release_scheduled', round(COALESCE(o.seller_payout_amount,0)*100)::bigint,
            'carrier_confirmed_delivery', jsonb_build_object('release_at', now() + interval '4 hours', 'source', _source));
    PERFORM public.screen_new_seller_delivery(o.id);
    PERFORM public.recalc_seller_trust(o.seller_id);
  END IF;
END $function$;
REVOKE EXECUTE ON FUNCTION public.set_order_shipping_status(uuid,shipping_status,text,text,text,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_order_shipping_status(uuid,shipping_status,text,text,text,text,jsonb) TO service_role;