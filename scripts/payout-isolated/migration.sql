-- Seller payout protection: tier schedule 0-49:10%, 50-74:30%, 75-99:70%, 100+:95%;
-- funds release 4h after CARRIER-confirmed delivery; first-five-delivery screening;
-- automatic holds; append-only payout ledger.

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS carrier_delivered_at timestamptz,
  ADD COLUMN IF NOT EXISTS payout_hold_reason text;

-- ---------- Ledger ----------
CREATE TABLE IF NOT EXISTS public.payout_ledger_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  order_id uuid,
  event text NOT NULL CHECK (event IN ('release_scheduled','screening_passed','hold_placed','hold_released','payout_allocated','adjustment','admin_decision')),
  amount_cents bigint,
  reason text,
  actor_id uuid,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_payout_ledger_seller ON public.payout_ledger_events(seller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payout_ledger_order ON public.payout_ledger_events(order_id);
GRANT SELECT ON public.payout_ledger_events TO authenticated;
GRANT ALL ON public.payout_ledger_events TO service_role;
ALTER TABLE public.payout_ledger_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Sellers read own payout ledger" ON public.payout_ledger_events
  FOR SELECT TO authenticated USING (seller_id = auth.uid());
CREATE POLICY "Owner and admins read payout ledger" ON public.payout_ledger_events
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'owner') OR public.has_role(auth.uid(), 'admin'));

CREATE OR REPLACE FUNCTION public.payout_ledger_append_only()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'payout ledger is append-only'; END $$;
DROP TRIGGER IF EXISTS trg_payout_ledger_append_only ON public.payout_ledger_events;
CREATE TRIGGER trg_payout_ledger_append_only BEFORE UPDATE OR DELETE ON public.payout_ledger_events
  FOR EACH ROW EXECUTE FUNCTION public.payout_ledger_append_only();

-- ---------- Tier + blocking helpers ----------
CREATE OR REPLACE FUNCTION public.payout_tier_pct(_deliveries integer)
RETURNS integer LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN _deliveries >= 100 THEN 95 WHEN _deliveries >= 75 THEN 70
              WHEN _deliveries >= 50 THEN 30 ELSE 10 END
$$;

CREATE OR REPLACE FUNCTION public.seller_release_pct(_seller uuid)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((
    SELECT CASE WHEN t.frozen THEN 0
                ELSE LEAST(95, GREATEST(0, COALESCE(t.manual_override_pct, t.instant_release_pct))) END
    FROM public.seller_trust t WHERE t.user_id = _seller), 10)
$$;

CREATE OR REPLACE FUNCTION public.order_payout_block_reason(_order_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN o.payout_held THEN COALESCE(o.payout_hold_reason, 'payout_hold')
    WHEN o.payment_status <> 'paid' THEN 'payment_' || o.payment_status
    WHEN o.lost_marked_at IS NOT NULL OR o.shipping_status IN ('lost_package','returned','delivery_failed') THEN 'delivery_investigation'
    WHEN o.insurance_status IN ('claim_pending') THEN 'delivery_investigation'
    WHEN EXISTS (SELECT 1 FROM public.disputes d WHERE d.order_id = o.id
                 AND d.closed_at IS NULL AND COALESCE(d.status,'') NOT IN ('closed','dismissed')) THEN 'active_dispute'
    WHEN EXISTS (SELECT 1 FROM public.fraud_flags f WHERE f.resolved_at IS NULL
                 AND f.details->>'order_id' = o.id::text) THEN 'fraud_flag'
    ELSE NULL END
  FROM public.orders o WHERE o.id = _order_id
$$;

-- ---------- Available balance (same columns, new rules) ----------
CREATE OR REPLACE VIEW public.v_seller_available_balance AS
SELECT o.seller_id,
  COALESCE(sum(GREATEST(0::numeric,
    floor(COALESCE(o.seller_payout_amount,0) * public.seller_release_pct(o.seller_id))
    - COALESCE(o.payout_paid_amount_cents,0))), 0)::bigint AS available_cents,
  count(*) AS eligible_orders
FROM public.orders o
WHERE o.payment_status = 'paid'
  AND COALESCE(o.refunded_amount,0) = 0
  AND o.carrier_delivered_at IS NOT NULL
  AND o.payout_eligible_at IS NOT NULL AND o.payout_eligible_at <= now()
  AND o.payout_paid_at IS NULL
  AND public.order_payout_block_reason(o.id) IS NULL
GROUP BY o.seller_id;

-- ---------- Allocation uses the released share only ----------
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
      AND carrier_delivered_at IS NOT NULL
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

-- ---------- Tier schedule in trust recalculation ----------
CREATE OR REPLACE FUNCTION public.recalc_seller_trust(_user_id uuid)
RETURNS public.seller_trust LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $function$
DECLARE
  _delivered INTEGER; _total_recent INTEGER; _refunds INTEGER; _disputes INTEGER; _late INTEGER;
  _unscanned INTEGER; _insurance_claims INTEGER;
  _refund_rate NUMERIC := 0; _dispute_rate NUMERIC := 0; _late_rate NUMERIC := 0;
  _tier public.seller_trust_tier; _instant INTEGER; _fraud_cap INTEGER := 100;
  _auto_freeze BOOLEAN := false; _row public.seller_trust;
BEGIN
  SELECT COUNT(*) INTO _delivered
  FROM public.orders o
  WHERE o.seller_id = _user_id
    AND o.status = 'delivered'
    AND o.payment_status = 'paid'
    AND COALESCE(o.refunded_amount, 0) = 0
    AND o.lost_marked_at IS NULL
    AND o.first_scan_at IS NOT NULL
    AND o.shipping_status <> 'returned'
    AND o.insurance_status NOT IN ('claim_pending','claim_approved','reimbursed')
    AND NOT EXISTS (SELECT 1 FROM public.disputes d WHERE d.order_id = o.id
        AND d.lifecycle_status NOT IN ('rejected','closed'))
    AND NOT EXISTS (SELECT 1 FROM public.fraud_flags f WHERE f.user_id = _user_id
        AND f.flag_type = 'insurance_fraud' AND f.resolved_at IS NULL
        AND (f.details->>'order_id')::uuid = o.id);

  SELECT COUNT(*) INTO _total_recent FROM public.orders WHERE seller_id = _user_id
    AND payment_status = 'paid' AND created_at > now() - interval '90 days';
  IF _total_recent >= 10 THEN
    SELECT COUNT(*) INTO _refunds FROM public.orders WHERE seller_id = _user_id AND payment_status = 'paid'
      AND COALESCE(refunded_amount,0) > 0 AND created_at > now() - interval '90 days';
    SELECT COUNT(*) INTO _disputes FROM public.disputes d JOIN public.orders o ON o.id = d.order_id
      WHERE o.seller_id = _user_id AND d.created_at > now() - interval '90 days';
    SELECT COUNT(*) INTO _late FROM public.orders WHERE seller_id = _user_id AND is_late_shipment = true
      AND created_at > now() - interval '90 days';
    _refund_rate := _refunds::numeric / _total_recent;
    _dispute_rate := _disputes::numeric / _total_recent;
    _late_rate := _late::numeric / _total_recent;
  END IF;
  SELECT COUNT(*) INTO _unscanned FROM public.orders WHERE seller_id = _user_id
    AND shipping_status = 'label_created' AND first_scan_at IS NULL AND label_purchased_at < now() - interval '5 days';
  SELECT COUNT(*) INTO _insurance_claims FROM public.insurance_claims c JOIN public.orders o ON o.id = c.order_id
    WHERE o.seller_id = _user_id AND c.status IN ('approved','paid') AND c.created_at > now() - interval '90 days';

  IF _refund_rate > 0.25 OR _dispute_rate > 0.10 OR _insurance_claims >= 5 THEN _auto_freeze := true; END IF;
  IF _refund_rate > 0.15 OR _dispute_rate > 0.05 OR _late_rate > 0.30 OR _unscanned >= 3 OR _insurance_claims >= 3 THEN
    _fraud_cap := 10;
  ELSIF _late_rate > 0.15 OR _unscanned >= 1 THEN
    _fraud_cap := 30;
  END IF;

  -- Approved schedule: 0-49 -> 10%, 50-74 -> 30%, 75-99 -> 70%, 100+ -> 95%
  IF _delivered >= 100 THEN _tier := 'gold';
  ELSIF _delivered >= 75 THEN _tier := 'silver';
  ELSIF _delivered >= 50 THEN _tier := 'bronze';
  ELSE _tier := 'new';
  END IF;
  _instant := LEAST(public.payout_tier_pct(_delivered), _fraud_cap);

  INSERT INTO public.seller_trust (user_id, completed_deliveries, tier, instant_release_pct, pending_release_pct, frozen, updated_at)
  VALUES (_user_id, _delivered, _tier, _instant, 100 - _instant, _auto_freeze, now())
  ON CONFLICT (user_id) DO UPDATE
    SET completed_deliveries = EXCLUDED.completed_deliveries, tier = EXCLUDED.tier,
        instant_release_pct = EXCLUDED.instant_release_pct, pending_release_pct = EXCLUDED.pending_release_pct,
        frozen = CASE WHEN public.seller_trust.frozen = true THEN true ELSE EXCLUDED.frozen END,
        updated_at = now()
  RETURNING * INTO _row;

  IF _auto_freeze THEN
    INSERT INTO public.fraud_flags (user_id, flag_type, severity, auto_action, details)
    SELECT _user_id, 'auto_freeze_payouts', 'high', 'freeze_payouts',
      jsonb_build_object('refund_rate', _refund_rate, 'dispute_rate', _dispute_rate,
        'insurance_claims_90d', _insurance_claims, 'late_rate', _late_rate, 'unscanned_labels', _unscanned)
    WHERE NOT EXISTS (SELECT 1 FROM public.fraud_flags WHERE user_id = _user_id
      AND flag_type = 'auto_freeze_payouts' AND resolved_at IS NULL);
  END IF;
  RETURN _row;
END $function$;

-- ---------- Admin notification helper ----------
CREATE OR REPLACE FUNCTION public.notify_payout_reviewers(_body text, _link text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record;
BEGIN
  FOR r IN SELECT DISTINCT user_id FROM public.user_roles WHERE role IN ('owner','admin') LOOP
    PERFORM public.notify_user(_user_id => r.user_id, _type => 'payout_review', _category => 'security',
                               _body => _body, _link => _link);
  END LOOP;
END $$;

-- ---------- First-five-delivery screening ----------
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

  IF o.tracking_number IS NULL OR o.first_scan_at IS NULL THEN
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

-- ---------- Carrier status: only carrier-confirmed delivery starts the 4h countdown ----------
CREATE OR REPLACE FUNCTION public.set_order_shipping_status(_order_id uuid, _status shipping_status, _source text DEFAULT 'system', _tracking_status text DEFAULT NULL, _location text DEFAULT NULL, _message text DEFAULT NULL, _raw jsonb DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $function$
DECLARE
  o public.orders%ROWTYPE;
  _carrier boolean := (_source LIKE 'shippo%' OR _source LIKE 'carrier%');
  _newly_delivered boolean;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'order not found %', _order_id; END IF;

  INSERT INTO public.shipment_events(order_id, shipping_status, source, tracking_status, location, message, raw)
  VALUES (_order_id, _status, _source, _tracking_status, _location, _message, _raw);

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

-- ---------- Payout fields are server-only ----------
-- SECURITY INVOKER on purpose: current_user is the definer only inside trusted payout functions.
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
     OR NEW.payout_paid_at IS DISTINCT FROM OLD.payout_paid_at
     OR NEW.payout_paid_amount_cents IS DISTINCT FROM OLD.payout_paid_amount_cents THEN
    RAISE EXCEPTION 'Payout fields can only be changed by the payout system';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_orders_guard_payout_fields ON public.orders;
CREATE TRIGGER trg_orders_guard_payout_fields BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.orders_guard_payout_fields();

-- ---------- Admin hold decisions (called by the server with the verified actor) ----------
CREATE OR REPLACE FUNCTION public.admin_decide_payout_hold(_actor uuid, _order_id uuid, _decision text, _reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE o public.orders%ROWTYPE; _block text;
BEGIN
  IF NOT (public.has_role(_actor, 'owner') OR public.has_role(_actor, 'admin')) THEN
    RAISE EXCEPTION 'Only the owner or an admin can decide payout holds';
  END IF;
  IF _decision NOT IN ('release','hold') THEN RAISE EXCEPTION 'invalid decision'; END IF;
  IF length(coalesce(trim(_reason),'')) < 3 THEN RAISE EXCEPTION 'A reason is required'; END IF;
  SELECT * INTO o FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'order not found'; END IF;

  IF _decision = 'hold' THEN
    UPDATE public.orders SET payout_held = true, payout_hold_reason = 'admin_hold' WHERE id = o.id;
    INSERT INTO public.payout_ledger_events(seller_id, order_id, event, amount_cents, reason, actor_id, details)
    VALUES (o.seller_id, o.id, 'hold_placed', round(COALESCE(o.seller_payout_amount,0)*100)::bigint, _reason, _actor, '{"by":"admin"}');
    RETURN jsonb_build_object('ok', true);
  END IF;

  -- Mandatory checks that no one can bypass here.
  IF o.carrier_delivered_at IS NULL THEN RAISE EXCEPTION 'Carrier has not confirmed delivery for this order'; END IF;
  IF o.payment_status <> 'paid' OR COALESCE(o.refunded_amount,0) > 0 THEN RAISE EXCEPTION 'Order is not in a payable state'; END IF;
  IF EXISTS (SELECT 1 FROM public.disputes d WHERE d.order_id = o.id AND d.closed_at IS NULL
             AND COALESCE(d.status,'') NOT IN ('closed','dismissed')) THEN
    RAISE EXCEPTION 'Resolve the open dispute before releasing this payout';
  END IF;
  IF o.lost_marked_at IS NOT NULL OR o.shipping_status IN ('lost_package','returned','delivery_failed')
     OR o.insurance_status = 'claim_pending' THEN
    RAISE EXCEPTION 'Close the delivery investigation before releasing this payout';
  END IF;

  -- Reviewed: resolve this order's screening/fraud flags with the decision on record.
  UPDATE public.fraud_flags SET resolved_at = now()
   WHERE resolved_at IS NULL AND details->>'order_id' = o.id::text;
  UPDATE public.orders SET payout_held = false, payout_hold_reason = NULL WHERE id = o.id;
  INSERT INTO public.payout_ledger_events(seller_id, order_id, event, amount_cents, reason, actor_id, details)
  VALUES (o.seller_id, o.id, 'hold_released', round(COALESCE(o.seller_payout_amount,0)*100)::bigint, _reason, _actor,
          jsonb_build_object('previous_reason', o.payout_hold_reason));
  _block := public.order_payout_block_reason(o.id);
  RETURN jsonb_build_object('ok', true, 'still_blocked', _block);
END $$;

-- ---------- Seller breakdown (service role) ----------
CREATE OR REPLACE FUNCTION public.seller_payout_breakdown(_seller uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH pct AS (SELECT public.seller_release_pct(_seller) AS p),
  rows AS (
    SELECT o.id, o.title, o.carrier_delivered_at, o.payout_eligible_at,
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

REVOKE ALL ON FUNCTION public.seller_payout_breakdown(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_decide_payout_hold(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.screen_new_seller_delivery(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_payout_reviewers(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.order_payout_block_reason(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.seller_release_pct(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.seller_payout_breakdown(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_decide_payout_hold(uuid, uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.screen_new_seller_delivery(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.order_payout_block_reason(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.seller_release_pct(uuid) TO service_role;

-- Re-apply the new tier schedule to every seller with a trust row.
SELECT public.recalc_seller_trust(user_id) FROM public.seller_trust;
