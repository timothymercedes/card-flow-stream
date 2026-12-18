-- Switch-off for restrictions.sql. Keeps every reduction, exclusion and appeal record.
-- The standing step returns to exactly what ran before (hash-checked in run.sh); the staff and appeal
-- entry points are closed. Run before rollback.sql when undoing the whole package.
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

REVOKE ALL ON FUNCTION public.exclude_order_from_seller_risk(uuid, text, text), public.revoke_seller_risk_exclusion(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lift_payout_restriction(uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.review_payout_relief(uuid, text, timestamptz, uuid, text) FROM PUBLIC, anon, authenticated, service_role;
