-- Live queue items are sold, so they carry the same 2–10 real photos as listings.
-- Additive only: existing queue items keep working with their single cover image.
ALTER TABLE public.auction_queue ADD COLUMN IF NOT EXISTS photos jsonb;
COMMENT ON COLUMN public.auction_queue.photos IS 'Real photos of the item (2–10 https URLs, never AI images); image_url mirrors the first one.';

-- Untracked envelope payout release (owner-approved Dec 1, 2026).
-- Tracked orders are unchanged: carrier delivery + 4 hours.
-- Untracked envelopes (merchandise under $20, no label, no tracking): the seller's tier share
-- becomes eligible when the buyer confirms receipt, or 14 days after the server-recorded mailing.
-- order_payout_block_reason (disputes, fraud flags, chargebacks, investigations, holds) still gates everything.
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS envelope_mailed_at timestamptz,
  ADD COLUMN IF NOT EXISTS buyer_received_at timestamptz;
COMMENT ON COLUMN public.orders.envelope_mailed_at IS 'Server-recorded mailing time of an untracked envelope; set only by mark_envelope_mailed.';
COMMENT ON COLUMN public.orders.buyer_received_at IS 'Buyer receipt confirmation for an untracked envelope; set only by confirm_envelope_received.';

-- Browsers can never set the new evidence columns.
CREATE OR REPLACE FUNCTION public.orders_guard_payout_fields()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF (auth.role() = 'service_role' AND auth.uid() IS NULL)
     OR current_user IN ('postgres','supabase_admin','service_role') THEN
    RETURN NEW;
  END IF;
  IF NEW.payout_eligible_at IS DISTINCT FROM OLD.payout_eligible_at
     OR NEW.payout_held IS DISTINCT FROM OLD.payout_held
     OR NEW.payout_hold_reason IS DISTINCT FROM OLD.payout_hold_reason
     OR NEW.carrier_delivered_at IS DISTINCT FROM OLD.carrier_delivered_at
     OR NEW.envelope_mailed_at IS DISTINCT FROM OLD.envelope_mailed_at
     OR NEW.buyer_received_at IS DISTINCT FROM OLD.buyer_received_at
     OR NEW.payout_paid_at IS DISTINCT FROM OLD.payout_paid_at
     OR NEW.payout_paid_amount_cents IS DISTINCT FROM OLD.payout_paid_amount_cents THEN
    RAISE EXCEPTION 'Payout fields can only be changed by the payout system';
  END IF;
  RETURN NEW;
END $$;

-- Same gates as before, plus server-recorded envelope mailing as delivery evidence (timing stays in payout_eligible_at).
CREATE OR REPLACE VIEW public.v_seller_available_balance AS
SELECT o.seller_id,
  COALESCE(sum(GREATEST(0::numeric,
    floor(COALESCE(o.seller_payout_amount,0) * public.seller_release_pct(o.seller_id))
    - COALESCE(o.payout_paid_amount_cents,0))), 0)::bigint AS available_cents,
  count(*) AS eligible_orders
FROM public.orders o
WHERE o.payment_status = 'paid'
  AND COALESCE(o.refunded_amount,0) = 0
  AND (o.carrier_delivered_at IS NOT NULL OR o.envelope_mailed_at IS NOT NULL)
  AND o.payout_eligible_at IS NOT NULL AND o.payout_eligible_at <= now()
  AND o.payout_paid_at IS NULL
  AND public.order_payout_block_reason(o.id) IS NULL
GROUP BY o.seller_id;

CREATE OR REPLACE FUNCTION public.allocate_payout_to_orders(_user_id uuid, _amount_cents integer, _completed_at timestamptz DEFAULT now())
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  remaining int := _amount_cents;
  r record;
  order_share int;
  _pct int := public.seller_release_pct(_user_id);
BEGIN
  FOR r IN
    SELECT id, GREATEST(0, floor(COALESCE(seller_payout_amount,0) * _pct) - COALESCE(payout_paid_amount_cents,0))::int AS owed
    FROM public.orders
    WHERE seller_id = _user_id
      AND (carrier_delivered_at IS NOT NULL OR envelope_mailed_at IS NOT NULL)
      AND payout_eligible_at <= now()
      AND payout_paid_at IS NULL
      AND payment_status = 'paid'
      AND COALESCE(refunded_amount,0) = 0
      AND public.order_payout_block_reason(id) IS NULL
    ORDER BY payout_eligible_at ASC
    FOR UPDATE
  LOOP
    EXIT WHEN remaining <= 0;
    CONTINUE WHEN r.owed <= 0;
    order_share := LEAST(remaining, r.owed);
    UPDATE public.orders SET
      payout_paid_amount_cents = COALESCE(payout_paid_amount_cents,0) + order_share,
      payout_paid_at = CASE WHEN COALESCE(payout_paid_amount_cents,0) + order_share >= COALESCE(seller_payout_amount,0)*100
                            THEN _completed_at ELSE payout_paid_at END
    WHERE id = r.id;
    INSERT INTO public.payout_ledger_events(seller_id, order_id, event, amount_cents, reason, details)
    VALUES (_user_id, r.id, 'payout_allocated', order_share, 'payout_completed', jsonb_build_object('release_pct', _pct));
    remaining := remaining - order_share;
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.seller_payout_breakdown(_seller uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH pct AS (SELECT public.seller_release_pct(_seller) AS p),
  rows AS (
    SELECT o.id, o.title, COALESCE(o.carrier_delivered_at, o.envelope_mailed_at) AS carrier_delivered_at, o.payout_eligible_at,
      round(COALESCE(o.seller_payout_amount,0)*100)::bigint AS payout_cents,
      COALESCE(o.payout_paid_amount_cents,0)::bigint AS paid_cents,
      public.order_payout_block_reason(o.id) AS block
    FROM public.orders o
    WHERE o.seller_id = _seller AND o.payment_status = 'paid' AND COALESCE(o.refunded_amount,0) = 0
  ),
  c AS (
    SELECT r.*,
      CASE WHEN r.block IS NULL AND r.carrier_delivered_at IS NOT NULL AND r.payout_eligible_at <= now()
           THEN GREATEST(0, floor(r.payout_cents * (SELECT p FROM pct) / 100.0)::bigint - r.paid_cents) ELSE 0 END AS available,
      CASE WHEN r.block IS NOT NULL THEN GREATEST(0, r.payout_cents - r.paid_cents) ELSE 0 END AS held
    FROM rows r
  )
  SELECT jsonb_build_object(
    'release_pct', (SELECT p FROM pct),
    'total_earnings_cents', COALESCE((SELECT sum(payout_cents) FROM c),0),
    'paid_out_cents', COALESCE((SELECT sum(paid_cents) FROM c),0),
    'available_cents', COALESCE((SELECT sum(available) FROM c),0),
    'on_hold_cents', COALESCE((SELECT sum(held) FROM c),0),
    'pending_cents', COALESCE((SELECT sum(GREATEST(0, payout_cents - paid_cents) - available - held) FROM c),0),
    'countdowns', COALESCE((SELECT jsonb_agg(jsonb_build_object('order_id', id, 'title', title,
        'release_at', payout_eligible_at, 'amount_cents', floor(payout_cents * (SELECT p FROM pct) / 100.0)::bigint)
        ORDER BY payout_eligible_at)
      FROM c WHERE block IS NULL AND carrier_delivered_at IS NOT NULL AND payout_eligible_at > now()), '[]'::jsonb),
    'holds', COALESCE((SELECT jsonb_agg(jsonb_build_object('order_id', id, 'title', title, 'reason', block, 'amount_cents', held))
      FROM c WHERE block IS NOT NULL AND held > 0), '[]'::jsonb)
  )
$$;

-- Untracked envelopes are untracked by design, so that alone is not a risk signal; all other signals still apply.
CREATE OR REPLACE FUNCTION public.screen_new_seller_delivery(_order_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o public.orders%ROWTYPE;
  _prior int; _signals jsonb := '[]'::jsonb; _high int := 0; _med int := 0;
  _avg numeric; _repeat int; _buyer_created timestamptz; _hold boolean;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = _order_id;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT count(*) INTO _prior FROM public.orders
    WHERE seller_id = o.seller_id AND id <> o.id AND carrier_delivered_at IS NOT NULL
      AND carrier_delivered_at <= COALESCE(o.carrier_delivered_at, now());
  IF _prior >= 5 THEN RETURN jsonb_build_object('enhanced', false); END IF;

  IF o.envelope_mailed_at IS NULL AND (o.tracking_number IS NULL OR o.first_scan_at IS NULL) THEN
    _signals := _signals || '"tracking_unverified"'; _high := _high + 1; END IF;
  IF EXISTS (SELECT 1 FROM public.fraud_flags f WHERE f.flag_type = 'tracking_reuse' AND f.resolved_at IS NULL
             AND (f.details->>'order_id' = o.id::text OR f.details->>'other_order_id' = o.id::text)) THEN
    _signals := _signals || '"tracking_reused"'; _high := _high + 1; END IF;

  SELECT avg(amount) INTO _avg FROM public.orders
    WHERE seller_id = o.seller_id AND id <> o.id AND payment_status = 'paid';
  IF COALESCE(o.amount,0) >= 2000 THEN
    _signals := _signals || '"very_high_order_value"'; _high := _high + 1;
  ELSIF COALESCE(o.amount,0) >= GREATEST(500, COALESCE(_avg,0) * 3) THEN
    _signals := _signals || '"unusual_order_value"'; _med := _med + 1; END IF;

  SELECT count(*) INTO _repeat FROM public.orders
    WHERE seller_id = o.seller_id AND buyer_id = o.buyer_id AND payment_status = 'paid'
      AND created_at > o.created_at - interval '7 days' AND created_at <= o.created_at + interval '7 days';
  IF _repeat >= 5 THEN _signals := _signals || '"repeated_buyer_orders"'; _high := _high + 1;
  ELSIF _repeat >= 3 THEN _signals := _signals || '"repeated_buyer_orders"'; _med := _med + 1; END IF;

  SELECT created_at INTO _buyer_created FROM public.profiles WHERE id = o.buyer_id;
  IF _buyer_created IS NOT NULL AND _buyer_created > o.created_at - interval '1 day' THEN
    _signals := _signals || '"new_buyer_account"'; _med := _med + 1; END IF;

  IF EXISTS (SELECT 1 FROM public.account_link_reviews a
             WHERE ((a.user_a = o.buyer_id AND a.user_b = o.seller_id) OR (a.user_a = o.seller_id AND a.user_b = o.buyer_id))
               AND a.status IN ('open','confirmed_duplicate')) THEN
    _signals := _signals || '"buyer_seller_linked"'; _high := _high + 1; END IF;

  IF o.first_scan_at IS NOT NULL AND o.carrier_delivered_at IS NOT NULL
     AND o.carrier_delivered_at - o.first_scan_at < interval '12 hours' THEN
    _signals := _signals || '"unusually_fast_delivery"'; _med := _med + 1; END IF;

  _hold := _high > 0 OR _med >= 2;
  IF _hold THEN
    UPDATE public.orders SET payout_held = true, payout_hold_reason = 'new_seller_screening' WHERE id = o.id;
    INSERT INTO public.fraud_flags (user_id, flag_type, severity, auto_action, details)
    VALUES (o.seller_id, 'new_seller_screening', CASE WHEN _high > 0 THEN 'high' ELSE 'medium' END, 'hold_payout',
            jsonb_build_object('order_id', o.id, 'signals', _signals, 'delivery_number', _prior + 1));
    INSERT INTO public.payout_ledger_events(seller_id, order_id, event, amount_cents, reason, details)
    VALUES (o.seller_id, o.id, 'hold_placed', round(COALESCE(o.seller_payout_amount,0)*100)::bigint,
            'new_seller_screening', jsonb_build_object('signals', _signals, 'delivery_number', _prior + 1));
    PERFORM public.notify_payout_reviewers(
      'A new seller''s delivered order needs payout review before funds are released.',
      '/admin?tab=fraud_security');
  ELSE
    INSERT INTO public.payout_ledger_events(seller_id, order_id, event, reason, details)
    VALUES (o.seller_id, o.id, 'screening_passed', 'new_seller_screening',
            jsonb_build_object('signals', _signals, 'delivery_number', _prior + 1));
  END IF;
  RETURN jsonb_build_object('enhanced', true, 'hold', _hold, 'signals', _signals);
END $$;

CREATE OR REPLACE FUNCTION public.mark_envelope_mailed(_order_id uuid, _seller uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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
END $$;

CREATE OR REPLACE FUNCTION public.confirm_envelope_received(_order_id uuid, _buyer uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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
    payout_eligible_at = LEAST(COALESCE(payout_eligible_at, now()), now())
  WHERE id = o.id;
  INSERT INTO public.shipment_events(order_id, shipping_status, source, message)
  VALUES (o.id, 'delivered', 'buyer_confirmed', 'Buyer confirmed receipt');
  INSERT INTO public.payout_ledger_events(seller_id, order_id, event, amount_cents, reason, details)
  VALUES (o.seller_id, o.id, 'release_scheduled', round(COALESCE(o.seller_payout_amount,0)*100)::bigint,
          'buyer_confirmed_receipt', jsonb_build_object('release_at', now()));
  PERFORM public.notify_user(_user_id => o.seller_id, _type => 'order', _category => 'marketplace',
    _body => 'The buyer confirmed they received "' || COALESCE(o.title,'item') || '".', _link => '/payouts');
  RETURN jsonb_build_object('received_at', now(), 'already', false);
END $$;

REVOKE ALL ON FUNCTION public.mark_envelope_mailed(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.confirm_envelope_received(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_envelope_mailed(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.confirm_envelope_received(uuid, uuid) TO service_role;