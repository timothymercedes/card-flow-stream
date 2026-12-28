-- CANDIDATE ONLY. All risk/freeze/reduction logic remains byte-identical outside these two predicates.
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
  _reasons text[] := '{}'; _open public.seller_payout_restrictions; _metrics jsonb;
  -- The freeze keeps counting every refund, dispute and claim, exactly as before.
  _all_refunds INTEGER; _all_disputes INTEGER; _all_claims INTEGER; _all_refund_rate NUMERIC := 0; _all_dispute_rate NUMERIC := 0;
BEGIN
  SELECT COUNT(*) INTO _delivered
  FROM public.orders o
  WHERE o.seller_id = _user_id
    AND o.status IN ('delivered','completed')
    AND o.payment_status = 'paid'
    AND COALESCE(o.refunded_amount, 0) = 0
    AND o.lost_marked_at IS NULL
    AND (o.first_scan_at IS NOT NULL OR (o.envelope_mailed_at IS NOT NULL AND (o.buyer_received_at >= o.envelope_mailed_at OR o.untracked_completed_at >= o.envelope_mailed_at + interval '14 days')))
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
      AND COALESCE(refunded_amount,0) > 0 AND created_at > now() - interval '90 days'
      AND lost_marked_at IS NULL
      AND insurance_status NOT IN ('claim_pending','claim_approved','reimbursed')
      AND NOT public.seller_risk_excluded(id, 'refund');
    SELECT COUNT(*) INTO _disputes FROM public.disputes d JOIN public.orders o ON o.id = d.order_id
      WHERE o.seller_id = _user_id AND d.created_at > now() - interval '90 days'
      AND d.lifecycle_status <> 'rejected'
      AND NOT public.seller_risk_excluded(o.id, 'dispute');
    SELECT COUNT(*) INTO _late FROM public.orders WHERE seller_id = _user_id AND is_late_shipment = true
      AND created_at > now() - interval '90 days'
      AND NOT public.seller_risk_excluded(id, 'late');
    SELECT COUNT(*) INTO _all_refunds FROM public.orders WHERE seller_id = _user_id AND payment_status = 'paid'
      AND COALESCE(refunded_amount,0) > 0 AND created_at > now() - interval '90 days';
    SELECT COUNT(*) INTO _all_disputes FROM public.disputes d JOIN public.orders o ON o.id = d.order_id
      WHERE o.seller_id = _user_id AND d.created_at > now() - interval '90 days';
    _all_refund_rate := _all_refunds::numeric / _total_recent;
    _all_dispute_rate := _all_disputes::numeric / _total_recent;
    _refund_rate := _refunds::numeric / _total_recent;
    _dispute_rate := _disputes::numeric / _total_recent;
    _late_rate := _late::numeric / _total_recent;
  END IF;
  SELECT COUNT(*) INTO _unscanned FROM public.orders WHERE seller_id = _user_id
    AND shipping_status = 'label_created' AND first_scan_at IS NULL AND label_purchased_at < now() - interval '5 days';
  SELECT COUNT(*) INTO _insurance_claims FROM public.insurance_claims c JOIN public.orders o ON o.id = c.order_id
    WHERE o.seller_id = _user_id AND c.status IN ('approved','paid') AND c.created_at > now() - interval '90 days';
  _all_claims := _insurance_claims;
  SELECT COUNT(*) INTO _insurance_claims FROM public.insurance_claims c JOIN public.orders o ON o.id = c.order_id
    WHERE o.seller_id = _user_id AND c.status IN ('approved','paid') AND c.created_at > now() - interval '90 days'
      AND NOT public.seller_risk_excluded(o.id, 'insurance');

  IF _all_refund_rate > 0.25 OR _all_dispute_rate > 0.10 OR _all_claims >= 5 THEN _auto_freeze := true; END IF;
  IF _refund_rate > 0.15 OR _dispute_rate > 0.05 OR _late_rate > 0.30 OR _unscanned >= 3 OR _insurance_claims >= 3 THEN
    _fraud_cap := 10;
  ELSIF _late_rate > 0.15 OR _unscanned >= 1 THEN
    _fraud_cap := 30;
  END IF;

  -- The documented grounds for a reduction, and an approved appeal's review period.
  IF _refund_rate > 0.15 THEN _reasons := _reasons || 'refund_rate'::text; END IF;
  IF _dispute_rate > 0.05 THEN _reasons := _reasons || 'dispute_rate'::text; END IF;
  IF _late_rate > 0.15 THEN _reasons := _reasons || 'late_rate'::text; END IF;
  IF _unscanned >= 1 THEN _reasons := _reasons || 'unscanned_labels'::text; END IF;
  IF _insurance_claims >= 3 THEN _reasons := _reasons || 'insurance_claims'::text; END IF;
  IF _fraud_cap < 100 AND EXISTS (SELECT 1 FROM public.seller_payout_restrictions r
      WHERE r.seller_id = _user_id AND r.relief_until > now()
        AND NOT EXISTS (SELECT 1 FROM public.seller_payout_relief_reviews v WHERE v.restriction_id = r.id)) THEN
    _fraud_cap := 100;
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

  -- The permanent record and the seller's notice. A fault here never blocks an order or a payout step.
  BEGIN
    SELECT * INTO _open FROM public.seller_payout_restrictions WHERE seller_id = _user_id AND ended_at IS NULL FOR UPDATE;
    IF _fraud_cap < 100 THEN
      IF _open.id IS NULL OR _open.pct <> _fraud_cap THEN
        IF _open.id IS NOT NULL THEN
          UPDATE public.seller_payout_restrictions SET ended_at = now(), end_reason = 'level_changed' WHERE id = _open.id;
        END IF;
        _metrics := jsonb_build_object('window_days', 90, 'paid_orders', _total_recent,
          'refunds_counted', COALESCE(_refunds, 0), 'disputes_counted', COALESCE(_disputes, 0), 'late_counted', COALESCE(_late, 0),
          'refund_rate', round(_refund_rate, 4), 'dispute_rate', round(_dispute_rate, 4), 'late_rate', round(_late_rate, 4),
          'unscanned_labels', _unscanned, 'insurance_claims_90d', _insurance_claims);
        INSERT INTO public.seller_payout_restrictions (seller_id, pct, reasons, metrics) VALUES (_user_id, _fraud_cap, _reasons, _metrics);
        BEGIN PERFORM public.notify_user(_user_id => _user_id, _type => 'system', _category => 'account',
          _body => 'Your payout share is temporarily reduced to ' || _fraud_cap || '% because of ' || public.payout_restriction_reason_text(_reasons)
            || ' in the last 90 days. It returns to 100% automatically once this improves. Orders outside your control are not counted. You can see the details and appeal under Appeals.',
          _link => '/appeals');
        EXCEPTION WHEN OTHERS THEN RAISE WARNING 'payout reduction notice not sent for %: %', _user_id, SQLERRM; END;
      END IF;
    ELSIF _open.id IS NOT NULL THEN
      UPDATE public.seller_payout_restrictions SET ended_at = now(), end_reason = 'resolved' WHERE id = _open.id;
      BEGIN PERFORM public.notify_user(_user_id => _user_id, _type => 'system', _category => 'account',
        _body => 'Your payout share is back to 100%. The reduction ended because the reasons for it no longer apply.', _link => '/appeals');
      EXCEPTION WHEN OTHERS THEN RAISE WARNING 'payout restore notice not sent for %: %', _user_id, SQLERRM; END;
    END IF;
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'payout reduction record not written for %: %', _user_id, SQLERRM;
  END;

  IF _auto_freeze THEN
    INSERT INTO public.fraud_flags (user_id, flag_type, severity, auto_action, details)
    SELECT _user_id, 'auto_freeze_payouts', 'high', 'freeze_payouts',
      jsonb_build_object('refund_rate', _all_refund_rate, 'dispute_rate', _all_dispute_rate,
        'insurance_claims_90d', _all_claims, 'late_rate', _late_rate, 'unscanned_labels', _unscanned)
    WHERE NOT EXISTS (SELECT 1 FROM public.fraud_flags WHERE user_id = _user_id
      AND flag_type = 'auto_freeze_payouts' AND resolved_at IS NULL);
  END IF;
  RETURN _row;
END $function$;
