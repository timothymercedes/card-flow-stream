-- Seller payout protection under the 100% rule (Owner decision, Dec 18 2026 03:23 UTC).
-- Apply after apply.sql. A reduction to 10% or 30% stays only while documented grounds exist; orders outside the
-- seller's control are not counted; the seller is told the reason and can appeal; 100% returns automatically;
-- every reduction and every exclusion is a permanent record. Thresholds, freezes, order holds, the 4-hour wait
-- and provider restrictions are unchanged. Moves no money. Switch off: restrictions-recovery.sql (keeps records).

-- 1. The permanent record of each reduction.
CREATE TABLE IF NOT EXISTS public.seller_payout_restrictions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  pct integer NOT NULL CHECK (pct IN (10, 30)),
  reasons text[] NOT NULL CHECK (cardinality(reasons) > 0),
  metrics jsonb NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  end_reason text CHECK (end_reason IN ('resolved','level_changed','appeal_approved')),
  ended_by uuid,
  end_note text,
  relief_until timestamptz,
  CONSTRAINT seller_payout_restrictions_end CHECK ((ended_at IS NULL) = (end_reason IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS seller_payout_restrictions_one_open ON public.seller_payout_restrictions(seller_id) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS seller_payout_restrictions_seller ON public.seller_payout_restrictions(seller_id, started_at DESC);

-- 2. Orders staff found to be outside the seller's control (never counted against the seller).
CREATE TABLE IF NOT EXISTS public.seller_risk_exclusions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL,
  seller_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('refund','dispute','late','insurance')),
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 10 AND 1000),
  recorded_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  revoked_by uuid,
  revoke_reason text
);
CREATE UNIQUE INDEX IF NOT EXISTS seller_risk_exclusions_one_active ON public.seller_risk_exclusions(order_id, kind) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS seller_risk_exclusions_seller ON public.seller_risk_exclusions(seller_id, created_at DESC);

-- 2b. A documented staff review of a serious NEW incident during the 30 days that follow an approved appeal
--     (Owner decision, Dec 18 2026 03:53 UTC). One per approved appeal; it ends that protection early, nothing more:
--     the seller's share is then decided by their current record, with the usual notice and the right to appeal.
CREATE TABLE IF NOT EXISTS public.seller_payout_relief_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restriction_id uuid NOT NULL,
  seller_id uuid NOT NULL,
  incident_kind text NOT NULL CHECK (incident_kind IN ('fraud_indicator','chargeback','dispute','refund','late_shipping','other_serious')),
  incident_at timestamptz NOT NULL,
  order_id uuid,
  note text NOT NULL CHECK (char_length(btrim(note)) BETWEEN 20 AND 1000),
  recorded_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS seller_payout_relief_reviews_one ON public.seller_payout_relief_reviews(restriction_id);
CREATE INDEX IF NOT EXISTS seller_payout_relief_reviews_seller ON public.seller_payout_relief_reviews(seller_id, created_at DESC);
REVOKE ALL ON public.seller_payout_relief_reviews FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.seller_payout_relief_reviews TO authenticated;
GRANT ALL ON public.seller_payout_relief_reviews TO service_role;
ALTER TABLE public.seller_payout_relief_reviews ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Sellers read own relief reviews" ON public.seller_payout_relief_reviews;
CREATE POLICY "Sellers read own relief reviews" ON public.seller_payout_relief_reviews FOR SELECT TO authenticated USING (seller_id = auth.uid());
DROP POLICY IF EXISTS "Staff read relief reviews" ON public.seller_payout_relief_reviews;
CREATE POLICY "Staff read relief reviews" ON public.seller_payout_relief_reviews FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'owner'));

REVOKE ALL ON public.seller_payout_restrictions, public.seller_risk_exclusions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.seller_payout_restrictions, public.seller_risk_exclusions TO authenticated;
GRANT ALL ON public.seller_payout_restrictions, public.seller_risk_exclusions TO service_role;
ALTER TABLE public.seller_payout_restrictions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_risk_exclusions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Sellers read own payout reductions" ON public.seller_payout_restrictions;
CREATE POLICY "Sellers read own payout reductions" ON public.seller_payout_restrictions FOR SELECT TO authenticated USING (seller_id = auth.uid());
DROP POLICY IF EXISTS "Staff read payout reductions" ON public.seller_payout_restrictions;
CREATE POLICY "Staff read payout reductions" ON public.seller_payout_restrictions FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'owner'));
DROP POLICY IF EXISTS "Sellers read own exclusions" ON public.seller_risk_exclusions;
CREATE POLICY "Sellers read own exclusions" ON public.seller_risk_exclusions FOR SELECT TO authenticated USING (seller_id = auth.uid());
DROP POLICY IF EXISTS "Staff read exclusions" ON public.seller_risk_exclusions;
CREATE POLICY "Staff read exclusions" ON public.seller_risk_exclusions FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'owner'));

-- 3. Permanent: no deletion by anyone; a record can only be closed once, never rewritten.
CREATE OR REPLACE FUNCTION public.seller_payout_records_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Payout protection records are permanent' USING ERRCODE = '42501'; END IF;
  IF TG_TABLE_NAME = 'seller_payout_relief_reviews' THEN RAISE EXCEPTION 'Payout protection records are permanent' USING ERRCODE = '42501'; END IF;
  IF TG_TABLE_NAME = 'seller_payout_restrictions' THEN
    IF OLD.ended_at IS NOT NULL OR NEW.ended_at IS NULL
       OR (NEW.id, NEW.seller_id, NEW.pct, NEW.reasons, NEW.metrics, NEW.started_at) IS DISTINCT FROM (OLD.id, OLD.seller_id, OLD.pct, OLD.reasons, OLD.metrics, OLD.started_at) THEN
      RAISE EXCEPTION 'A payout reduction record can only be closed once' USING ERRCODE = '42501';
    END IF;
  ELSE
    IF OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL
       OR (NEW.id, NEW.order_id, NEW.seller_id, NEW.kind, NEW.reason, NEW.recorded_by, NEW.created_at) IS DISTINCT FROM (OLD.id, OLD.order_id, OLD.seller_id, OLD.kind, OLD.reason, OLD.recorded_by, OLD.created_at) THEN
      RAISE EXCEPTION 'An exclusion record can only be withdrawn once' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $function$;
DROP TRIGGER IF EXISTS seller_payout_restrictions_guard ON public.seller_payout_restrictions;
CREATE TRIGGER seller_payout_restrictions_guard BEFORE UPDATE OR DELETE ON public.seller_payout_restrictions FOR EACH ROW EXECUTE FUNCTION public.seller_payout_records_guard();
DROP TRIGGER IF EXISTS seller_payout_relief_reviews_guard ON public.seller_payout_relief_reviews;
CREATE TRIGGER seller_payout_relief_reviews_guard BEFORE UPDATE OR DELETE ON public.seller_payout_relief_reviews FOR EACH ROW EXECUTE FUNCTION public.seller_payout_records_guard();
DROP TRIGGER IF EXISTS seller_risk_exclusions_guard ON public.seller_risk_exclusions;
CREATE TRIGGER seller_risk_exclusions_guard BEFORE UPDATE OR DELETE ON public.seller_risk_exclusions FOR EACH ROW EXECUTE FUNCTION public.seller_payout_records_guard();

-- 4. Helpers.
CREATE OR REPLACE FUNCTION public.seller_risk_excluded(_order uuid, _kind text) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT EXISTS (SELECT 1 FROM public.seller_risk_exclusions x WHERE x.order_id = _order AND x.kind = _kind AND x.revoked_at IS NULL)
$function$;
REVOKE ALL ON FUNCTION public.seller_risk_excluded(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.seller_risk_excluded(uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.payout_restriction_reason_text(_reasons text[]) RETURNS text
 LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $function$
  SELECT COALESCE(string_agg(CASE r
    WHEN 'refund_rate' THEN 'a high share of refunded orders'
    WHEN 'dispute_rate' THEN 'a high share of disputed orders'
    WHEN 'late_rate' THEN 'a high share of late shipments'
    WHEN 'unscanned_labels' THEN 'shipping labels the carrier never scanned'
    WHEN 'insurance_claims' THEN 'repeated shipping insurance claims'
    ELSE r END, ', ' ORDER BY ord), 'account risk indicators')
  FROM unnest(_reasons) WITH ORDINALITY AS u(r, ord)
$function$;

-- 5. The standing step: same thresholds and freezes as today, with outside-control orders left out,
--    the grounds recorded, the seller told, and 100% restored as soon as the grounds are gone.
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
END $function$
;

-- 6. Staff record that an order's refund, dispute or late shipment was outside the seller's control.
CREATE OR REPLACE FUNCTION public.exclude_order_from_seller_risk(_order uuid, _kind text, _reason text) RETURNS uuid
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _seller uuid; _id uuid; _by uuid := auth.uid();
BEGIN
  IF _by IS NULL OR NOT (public.has_role(_by, 'admin') OR public.has_role(_by, 'owner')) THEN RAISE EXCEPTION 'admin only' USING ERRCODE = '42501'; END IF;
  IF NOT public.security_actor_active() OR NOT public.staff_code_unlocked() THEN RAISE EXCEPTION 'Personal staff authorization required' USING ERRCODE = '42501'; END IF;
  SELECT seller_id INTO _seller FROM public.orders WHERE id = _order;
  IF _seller IS NULL THEN RAISE EXCEPTION 'Order not found'; END IF;
  IF _seller = _by THEN RAISE EXCEPTION 'A different staff member must review your own order' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.seller_risk_exclusions (order_id, seller_id, kind, reason, recorded_by) VALUES (_order, _seller, _kind, btrim(_reason), _by) RETURNING id INTO _id;
  PERFORM public.recalc_seller_trust(_seller);
  RETURN _id;
END $function$;
CREATE OR REPLACE FUNCTION public.revoke_seller_risk_exclusion(_exclusion uuid, _reason text) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _seller uuid; _by uuid := auth.uid();
BEGIN
  IF _by IS NULL OR NOT (public.has_role(_by, 'admin') OR public.has_role(_by, 'owner')) THEN RAISE EXCEPTION 'admin only' USING ERRCODE = '42501'; END IF;
  IF NOT public.security_actor_active() OR NOT public.staff_code_unlocked() THEN RAISE EXCEPTION 'Personal staff authorization required' USING ERRCODE = '42501'; END IF;
  IF char_length(btrim(COALESCE(_reason, ''))) < 10 THEN RAISE EXCEPTION 'A reason is required'; END IF;
  UPDATE public.seller_risk_exclusions SET revoked_at = now(), revoked_by = _by, revoke_reason = btrim(_reason)
   WHERE id = _exclusion AND revoked_at IS NULL RETURNING seller_id INTO _seller;
  IF _seller IS NULL THEN RAISE EXCEPTION 'Exclusion not found'; END IF;
  PERFORM public.recalc_seller_trust(_seller);
END $function$;
REVOKE ALL ON FUNCTION public.exclude_order_from_seller_risk(uuid, text, text), public.revoke_seller_risk_exclusion(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.exclude_order_from_seller_risk(uuid, text, text), public.revoke_seller_risk_exclusion(uuid, text) TO authenticated, service_role;

-- 7. An approved appeal ends the reduction and starts a 30-day review period in which it is not re-imposed.
--    Server only; the reviewer must be staff and never the seller.
CREATE OR REPLACE FUNCTION public.lift_payout_restriction(_restriction uuid, _seller uuid, _staff uuid, _note text) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _r public.seller_payout_restrictions;
BEGIN
  IF _staff IS NULL OR NOT (public.has_role(_staff, 'admin') OR public.has_role(_staff, 'owner')) THEN RAISE EXCEPTION 'admin only' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _r FROM public.seller_payout_restrictions WHERE id = _restriction FOR UPDATE;
  IF _r.id IS NULL OR _r.seller_id IS DISTINCT FROM _seller THEN RAISE EXCEPTION 'Reduction not found for this seller'; END IF;
  IF _r.seller_id = _staff THEN RAISE EXCEPTION 'A different staff member must review your appeal' USING ERRCODE = '42501'; END IF;
  -- The appealed record may have been replaced by a different level since the appeal was filed: lift the one in force.
  IF _r.ended_at IS NOT NULL THEN
    -- Only a change of level continues the appealed reduction. One that ended by itself or by an earlier approval is over:
    -- a later, separate reduction was never appealed and is not lifted.
    IF _r.end_reason IS DISTINCT FROM 'level_changed' THEN RETURN; END IF;
    SELECT * INTO _r FROM public.seller_payout_restrictions WHERE seller_id = _seller AND ended_at IS NULL FOR UPDATE;
    IF _r.id IS NULL THEN RETURN; END IF;
  END IF;
  IF char_length(btrim(COALESCE(_note, ''))) < 5 THEN RAISE EXCEPTION 'A decision note is required'; END IF;
  UPDATE public.seller_payout_restrictions SET ended_at = now(), end_reason = 'appeal_approved', ended_by = _staff, end_note = btrim(_note),
         relief_until = now() + interval '30 days' WHERE id = _r.id;
  PERFORM public.recalc_seller_trust(_r.seller_id);
END $function$;
REVOKE ALL ON FUNCTION public.lift_payout_restriction(uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lift_payout_restriction(uuid, uuid, uuid, text) TO service_role;

-- 7b. Owner or Admin, personal staff code, never their own account: record a serious new incident during the 30 days.
--     The incident must have happened after the appeal was approved; an order named must be the seller's.
CREATE OR REPLACE FUNCTION public.review_payout_relief(_seller uuid, _incident_kind text, _incident_at timestamptz, _order uuid, _note text) RETURNS uuid
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _by uuid := auth.uid(); _r public.seller_payout_restrictions; _id uuid;
BEGIN
  IF _by IS NULL OR NOT (public.has_role(_by, 'admin') OR public.has_role(_by, 'owner')) THEN RAISE EXCEPTION 'admin only' USING ERRCODE = '42501'; END IF;
  IF NOT public.security_actor_active() OR NOT public.staff_code_unlocked() THEN RAISE EXCEPTION 'Personal staff authorization required' USING ERRCODE = '42501'; END IF;
  IF _seller = _by THEN RAISE EXCEPTION 'A different staff member must review your own account' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _r FROM public.seller_payout_restrictions r WHERE r.seller_id = _seller AND r.relief_until > now()
     AND NOT EXISTS (SELECT 1 FROM public.seller_payout_relief_reviews v WHERE v.restriction_id = r.id)
   ORDER BY r.ended_at DESC LIMIT 1 FOR UPDATE;
  IF _r.id IS NULL THEN RAISE EXCEPTION 'This seller has no appeal protection period in force'; END IF;
  IF _incident_at IS NULL OR _incident_at <= _r.ended_at OR _incident_at > now() THEN RAISE EXCEPTION 'The incident must have happened after the appeal was approved'; END IF;
  IF char_length(btrim(COALESCE(_note, ''))) < 20 THEN RAISE EXCEPTION 'Describe the incident and the evidence (20+ characters)'; END IF;
  IF _order IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.id = _order AND o.seller_id = _seller) THEN RAISE EXCEPTION 'That order is not one of this seller''s'; END IF;
  INSERT INTO public.seller_payout_relief_reviews (restriction_id, seller_id, incident_kind, incident_at, order_id, note, recorded_by)
  VALUES (_r.id, _seller, _incident_kind, _incident_at, _order, btrim(_note), _by) RETURNING id INTO _id;
  BEGIN INSERT INTO public.notifications (user_id, type, body, link) VALUES (_seller, 'system',
    'The 30-day protection that followed your approved appeal ended early after a documented staff review of a new incident. Your payout share is now decided by your current record. If it is reduced you will get a separate notice with the reason, and you can appeal under Appeals.', '/appeals');
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'relief review notice not sent for %: %', _seller, SQLERRM; END;
  PERFORM public.recalc_seller_trust(_seller);
  RETURN _id;
END $function$;
REVOKE ALL ON FUNCTION public.review_payout_relief(uuid, text, timestamptz, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_payout_relief(uuid, text, timestamptz, uuid, text) TO authenticated, service_role;

-- 8. Sellers appeal a reduction through the existing Appeals page.
ALTER TABLE public.restriction_appeals DROP CONSTRAINT IF EXISTS restriction_appeals_restriction_kind_check;
ALTER TABLE public.restriction_appeals ADD CONSTRAINT restriction_appeals_restriction_kind_check
  CHECK (restriction_kind = ANY (ARRAY['suspension'::text, 'account_hold'::text, 'buyer_restriction'::text, 'listing_block'::text, 'other'::text, 'payout_reduction'::text]));

-- 9. Existing sellers: recompute once, so every reduction that stays has its record and notice.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT user_id FROM public.seller_trust ORDER BY user_id LOOP
    BEGIN PERFORM public.recalc_seller_trust(r.user_id);
    EXCEPTION WHEN OTHERS THEN RAISE WARNING 'payout share not recomputed for %: %', r.user_id, SQLERRM; END;
  END LOOP;
END $$;
