CREATE OR REPLACE FUNCTION public.payout_tier_pct(_deliveries integer)
 RETURNS integer
 LANGUAGE sql
 IMMUTABLE
AS $function$
  SELECT CASE WHEN _deliveries >= 100 THEN 95 WHEN _deliveries >= 75 THEN 70
              WHEN _deliveries >= 50 THEN 30 ELSE 10 END
$function$
;

CREATE OR REPLACE FUNCTION public.seller_release_pct(_seller uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE((
    SELECT CASE WHEN t.frozen THEN 0
                ELSE LEAST(95, GREATEST(0, COALESCE(t.manual_override_pct, t.instant_release_pct))) END
    FROM public.seller_trust t WHERE t.user_id = _seller), 10)
$function$
;

CREATE OR REPLACE FUNCTION public.seller_payout_breakdown(_seller uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$
;

CREATE OR REPLACE FUNCTION public.order_payout_block_reason(_order_id uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$
;

CREATE OR REPLACE FUNCTION public.recalc_seller_trust(_user_id uuid)
 RETURNS seller_trust
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
END $function$
;

CREATE OR REPLACE FUNCTION public.admin_reset_seller_trust(_user_id uuid, _reason text)
 RETURNS seller_trust
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _row public.seller_trust;
BEGIN IF auth.role() IN ('authenticated','anon') AND (NOT public.security_actor_active() OR NOT public.staff_code_unlocked()) THEN RAISE EXCEPTION 'Personal staff authorization required' USING ERRCODE='42501'; END IF;
  IF NOT (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner')) THEN
    RAISE EXCEPTION 'admin only';
  END IF;
  UPDATE public.seller_trust
     SET completed_deliveries = 0,
         tier = 'new',
         instant_release_pct = 10,
         pending_release_pct = 90,
         manual_override_pct = NULL,
         frozen = false,
         updated_at = now()
   WHERE user_id = _user_id
   RETURNING * INTO _row;

  INSERT INTO public.fraud_flags (user_id, flag_type, severity, auto_action, details)
  VALUES (_user_id, 'manual_trust_reset', 'medium', 'reset_progression',
          jsonb_build_object('admin_id', auth.uid(), 'reason', _reason));

  RETURN _row;
END $function$
;

