CREATE OR REPLACE FUNCTION public.apply_intro_promo_commission(_order_id uuid, _seller_id uuid, _sale_cents bigint, _standard_commission_cents bigint, _at timestamp with time zone DEFAULT now())
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE u public.promotion_order_usage%ROWTYPE; e public.promotion_enrollments%ROWTYPE; o record; s record;
        v_found boolean; v_sale bigint; v_promo bigint; v_comm bigint;
BEGIN
  SELECT * INTO u FROM public.promotion_order_usage WHERE order_id = _order_id FOR UPDATE;
  v_found := FOUND;
  IF v_found AND u.status IN ('reserved', 'applied') THEN RETURN u.commission_cents; END IF;
  IF v_found AND u.status IN ('lapsed', 'returned') THEN RETURN _standard_commission_cents; END IF;
  IF _sale_cents <= 0 THEN RETURN _standard_commission_cents; END IF;

  -- Scope: Marketplace (accepted Vault offers included, Owner decision Dec 12 2026), Live Auction and Local Pickup merchandise.
  -- PB Hub and PB Bazaar are excluded.
  SELECT ord.seller_id, ord.buyer_id, ord.payment_status, ord.paid_at, ord.amount, ord.shipping_amount, ord.vault_offer_id, l.channel
    INTO o FROM public.orders ord LEFT JOIN public.listings l ON l.id = ord.listing_id WHERE ord.id = _order_id;
  IF NOT FOUND OR o.seller_id <> _seller_id
     OR (o.channel IS NOT NULL AND o.channel <> 'marketplace') THEN RETURN _standard_commission_cents; END IF;
  v_sale := LEAST(_sale_cents, public.order_merch_cents(o.amount, o.shipping_amount));
  IF v_sale <= 0 THEN RETURN _standard_commission_cents; END IF;

  SELECT * INTO e FROM public.promotion_enrollments
   WHERE program = 'intro_3pct' AND status = 'active' AND (user_id = _seller_id OR _seller_id = ANY (linked_user_ids))
     AND activated_at <= _at AND expires_at > _at
   ORDER BY activated_at LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN RETURN _standard_commission_cents; END IF;
  -- A purchase by the seller or a linked account never draws on the promotion.
  IF o.buyer_id = e.user_id OR o.buyer_id = _seller_id OR o.buyer_id = ANY (e.linked_user_ids) THEN RETURN _standard_commission_cents; END IF;
  SELECT is_seller, seller_status INTO s FROM public.profiles WHERE id = _seller_id;
  IF NOT FOUND OR NOT (coalesce(s.is_seller, false) AND s.seller_status = 'approved') THEN RETURN _standard_commission_cents; END IF;

  -- Give back amounts held by checkouts that were abandoned (unpaid for 30 minutes, or the order is gone).
  PERFORM public.intro_promo_release_reservation(x.order_id, 'abandoned')
     FROM (SELECT pu.order_id FROM public.promotion_order_usage pu LEFT JOIN public.orders po ON po.id = pu.order_id
            WHERE pu.enrollment_id = e.id AND pu.status = 'reserved' AND pu.order_id <> _order_id
              AND (po.id IS NULL OR (coalesce(po.payment_status, '') <> 'paid' AND pu.updated_at < now() - interval '30 minutes'))
            ORDER BY pu.order_id) x;
  SELECT * INTO e FROM public.promotion_enrollments WHERE id = e.id;

  v_promo := LEAST(v_sale, GREATEST(0, e.cap_cents - e.used_cents - e.reserved_cents));
  IF v_promo = 0 THEN RETURN _standard_commission_cents; END IF;
  v_comm := round(v_promo * e.rate_bps / 10000.0)::bigint
          + round(_standard_commission_cents::numeric * (_sale_cents - v_promo) / _sale_cents)::bigint;
  INSERT INTO public.promotion_order_usage (order_id, enrollment_id, seller_id, sale_cents, promo_cents, standard_commission_cents, commission_cents, status, returned_cents, reason, finalized_at)
  VALUES (_order_id, e.id, _seller_id, _sale_cents, v_promo, _standard_commission_cents, v_comm, 'reserved', 0, NULL, NULL)
  ON CONFLICT (order_id) DO UPDATE SET enrollment_id = EXCLUDED.enrollment_id, seller_id = EXCLUDED.seller_id, sale_cents = EXCLUDED.sale_cents,
    promo_cents = EXCLUDED.promo_cents, standard_commission_cents = EXCLUDED.standard_commission_cents, commission_cents = EXCLUDED.commission_cents,
    status = 'reserved', returned_cents = 0, reason = NULL, finalized_at = NULL, updated_at = now();
  UPDATE public.promotion_enrollments SET reserved_cents = reserved_cents + v_promo WHERE id = e.id;
  UPDATE public.seller_commission_allocations SET commission_cents = v_comm, updated_at = now() WHERE order_id = _order_id;
  INSERT INTO public.promotion_enrollment_events (enrollment_id, user_id, action, details)
  VALUES (e.id, _seller_id, 'sale_reserved', jsonb_build_object('order_id', _order_id, 'promo_cents', v_promo, 'commission_cents', v_comm, 'standard_commission_cents', _standard_commission_cents));
  -- Commission worked out after the payment already succeeded (offers taken in a live show): settle straight away.
  IF o.payment_status = 'paid' THEN RETURN public.intro_promo_finalize(_order_id, coalesce(o.paid_at, _at)); END IF;
  RETURN v_comm;
END $function$
;

CREATE OR REPLACE FUNCTION public.intro_promo_eligibility(_user_id uuid, _linked uuid[] DEFAULT '{}'::uuid[])
 RETURNS text[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE p record; r text[] := '{}'::text[]; v_ids uuid[];
BEGIN
  IF _user_id IS NULL THEN RETURN ARRAY['no_account']; END IF;
  SELECT is_seller, seller_status, verification_status, stripe_account_id, stripe_charges_enabled, stripe_payouts_enabled
    INTO p FROM public.profiles WHERE id = _user_id;
  IF NOT FOUND THEN RETURN ARRAY['no_account']; END IF;
  IF NOT (coalesce(p.is_seller, false) AND coalesce(p.seller_status, '') = 'approved') THEN r := array_append(r, 'seller_not_approved'); END IF;
  IF coalesce(p.verification_status, '') NOT IN ('approved', 'verified') THEN r := array_append(r, 'identity_not_verified'); END IF;
  IF p.stripe_account_id IS NULL OR NOT coalesce(p.stripe_charges_enabled, false) OR NOT coalesce(p.stripe_payouts_enabled, false) THEN
    r := array_append(r, 'payout_not_ready');
  END IF;
  v_ids := array_append(coalesce(_linked, '{}'::uuid[]), _user_id);
  IF EXISTS (SELECT 1 FROM public.orders o WHERE o.seller_id = ANY (v_ids) AND o.payment_status = 'paid'
               AND coalesce(o.status, '') NOT IN ('cancelled', 'canceled', 'refunded')
               AND coalesce(o.refunded_amount, 0) < coalesce(o.amount, 0)) THEN
    r := array_append(r, 'has_prior_sales');
  END IF;
  RETURN r;
END $function$
;

CREATE OR REPLACE FUNCTION public.intro_promo_finalize(_order_id uuid, _paid_at timestamp with time zone)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE u public.promotion_order_usage%ROWTYPE; e public.promotion_enrollments%ROWTYPE; v_promo bigint; v_comm bigint; v_reason text;
BEGIN
  SELECT * INTO u FROM public.promotion_order_usage WHERE order_id = _order_id FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF u.status IN ('applied', 'returned') THEN RETURN u.commission_cents; END IF;
  IF u.status = 'lapsed' THEN RETURN u.standard_commission_cents; END IF;
  SELECT * INTO e FROM public.promotion_enrollments WHERE id = u.enrollment_id FOR UPDATE;
  IF u.status = 'reserved' THEN
    UPDATE public.promotion_enrollments SET reserved_cents = GREATEST(0, reserved_cents - u.promo_cents) WHERE id = e.id;
    e.reserved_cents := GREATEST(0, e.reserved_cents - u.promo_cents);
  END IF;
  IF e.status NOT IN ('active', 'completed') THEN v_promo := 0; v_reason := 'promotion_ended';
  ELSIF _paid_at < e.activated_at OR _paid_at >= e.expires_at THEN v_promo := 0; v_reason := 'paid_after_14_days';
  ELSE
    v_promo := LEAST(u.promo_cents, GREATEST(0, e.cap_cents - e.used_cents - e.reserved_cents));
    IF v_promo = 0 THEN v_reason := 'allowance_used'; END IF;
  END IF;
  IF v_promo = 0 THEN
    UPDATE public.promotion_order_usage SET status = 'lapsed', reason = v_reason, commission_cents = standard_commission_cents, finalized_at = now(), updated_at = now() WHERE order_id = _order_id;
    UPDATE public.seller_commission_allocations SET commission_cents = u.standard_commission_cents, updated_at = now() WHERE order_id = _order_id;
    INSERT INTO public.promotion_enrollment_events (enrollment_id, user_id, action, details)
    VALUES (e.id, u.seller_id, 'sale_lapsed', jsonb_build_object('order_id', _order_id, 'reason', v_reason, 'quoted_commission_cents', u.commission_cents, 'commission_cents', u.standard_commission_cents));
    RETURN u.standard_commission_cents;
  END IF;
  v_comm := round(v_promo * e.rate_bps / 10000.0)::bigint
          + round(u.standard_commission_cents::numeric * (u.sale_cents - v_promo) / u.sale_cents)::bigint;
  UPDATE public.promotion_order_usage SET status = 'applied', promo_cents = v_promo, commission_cents = v_comm, reason = NULL, finalized_at = now(), updated_at = now() WHERE order_id = _order_id;
  UPDATE public.promotion_enrollments SET used_cents = used_cents + v_promo,
    status = CASE WHEN used_cents + v_promo >= cap_cents THEN 'completed' ELSE status END WHERE id = e.id;
  UPDATE public.seller_commission_allocations SET commission_cents = v_comm, updated_at = now() WHERE order_id = _order_id;
  INSERT INTO public.promotion_enrollment_events (enrollment_id, user_id, action, details)
  VALUES (e.id, u.seller_id, 'sale_applied', jsonb_build_object('order_id', _order_id, 'promo_cents', v_promo, 'commission_cents', v_comm, 'standard_commission_cents', u.standard_commission_cents, 'paid_at', _paid_at));
  RETURN v_comm;
END $function$
;

CREATE OR REPLACE FUNCTION public.intro_promo_rate_bps(_seller_id uuid, _at timestamp with time zone DEFAULT now())
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT e.rate_bps FROM public.promotion_enrollments e
  WHERE e.program = 'intro_3pct' AND e.status = 'active' AND (e.user_id = _seller_id OR _seller_id = ANY (e.linked_user_ids))
    AND e.activated_at <= _at AND e.expires_at > _at
  ORDER BY e.activated_at LIMIT 1 $function$
;

CREATE OR REPLACE FUNCTION public.intro_promo_release_reservation(_order_id uuid, _reason text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE u public.promotion_order_usage%ROWTYPE;
BEGIN
  SELECT * INTO u FROM public.promotion_order_usage WHERE order_id = _order_id FOR UPDATE;
  IF NOT FOUND OR u.status <> 'reserved' THEN RETURN false; END IF;
  UPDATE public.promotion_order_usage SET status = 'released', reason = _reason, updated_at = now() WHERE order_id = _order_id;
  UPDATE public.promotion_enrollments SET reserved_cents = GREATEST(0, reserved_cents - u.promo_cents) WHERE id = u.enrollment_id;
  UPDATE public.seller_commission_allocations SET commission_cents = u.standard_commission_cents, updated_at = now()
   WHERE order_id = _order_id AND status <> 'confirmed';
  INSERT INTO public.promotion_enrollment_events (enrollment_id, user_id, action, details)
  VALUES (u.enrollment_id, u.seller_id, 'reservation_released', jsonb_build_object('order_id', _order_id, 'promo_cents', u.promo_cents, 'reason', _reason));
  RETURN true;
END $function$
;

CREATE OR REPLACE FUNCTION public.order_merch_cents(_amount numeric, _shipping numeric)
 RETURNS bigint
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT GREATEST(0, round(coalesce(_amount,0)*100)::bigint - round(coalesce(_shipping,0)*100)::bigint)
$function$
;

CREATE OR REPLACE FUNCTION public.orders_finalize_intro_promo()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_quoted bigint; v_enrollment uuid; v_seller uuid; v_final bigint; v_delta bigint; v_commission numeric; v_payout numeric;
BEGIN
  IF NOT (NEW.payment_status = 'paid' AND OLD.payment_status IS DISTINCT FROM 'paid') THEN RETURN NEW; END IF;
  BEGIN
    SELECT commission_cents, enrollment_id, seller_id INTO v_quoted, v_enrollment, v_seller
      FROM public.promotion_order_usage WHERE order_id = NEW.id AND status IN ('reserved', 'released');
    IF NOT FOUND THEN RETURN NEW; END IF;
    v_final := public.intro_promo_finalize(NEW.id, coalesce(NEW.paid_at, now()));
    IF v_final IS NULL OR v_final = v_quoted THEN RETURN NEW; END IF;
    v_delta := v_final - v_quoted;
    IF NEW.commission_amount IS NOT NULL AND round(NEW.commission_amount * 100)::bigint = v_quoted
       AND (NEW.seller_payout_amount IS NULL OR round(NEW.seller_payout_amount * 100)::bigint - v_delta >= 0) THEN
      v_commission := v_final / 100.0;
      v_payout := CASE WHEN NEW.seller_payout_amount IS NULL THEN NULL ELSE (round(NEW.seller_payout_amount * 100)::bigint - v_delta) / 100.0 END;
      INSERT INTO public.promotion_enrollment_events (enrollment_id, user_id, action, details)
      VALUES (v_enrollment, v_seller, 'commission_corrected', jsonb_build_object('order_id', NEW.id, 'from_cents', v_quoted, 'to_cents', v_final));
      NEW.commission_amount := v_commission;
      NEW.seller_payout_amount := v_payout;
    ELSE
      INSERT INTO public.promotion_enrollment_events (enrollment_id, user_id, action, details)
      VALUES (v_enrollment, v_seller, 'commission_review_needed', jsonb_build_object('order_id', NEW.id, 'quoted_cents', v_quoted, 'final_cents', v_final));
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'intro promotion settlement skipped for order %: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.promotion_enrollments_activation_gate()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE v_reasons text[]; v_rate int;
BEGIN
  IF NEW.program <> 'intro_3pct' THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    -- A new enrollment takes the rate in force, which is the column's own default (5% since the seller tiers; 3% again
    -- only if the tiers are switched off). No other rate can be given, by anyone.
    SELECT pg_get_expr(d.adbin, d.adrelid)::int INTO v_rate FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid = d.adrelid AND a.attnum = d.adnum
     WHERE d.adrelid = 'public.promotion_enrollments'::regclass AND a.attname = 'rate_bps';
    IF v_rate IS NULL OR NEW.rate_bps IS DISTINCT FROM v_rate OR NEW.cap_cents <> 300000 THEN
      RAISE EXCEPTION 'the promotion rate and limit are fixed' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.rate_bps IS DISTINCT FROM OLD.rate_bps OR NEW.cap_cents IS DISTINCT FROM OLD.cap_cents THEN
    -- An enrollment keeps the rate and limit it was given for good.
    RAISE EXCEPTION 'the promotion rate and limit are fixed' USING ERRCODE = '23514';
  END IF;
  IF NEW.status = 'active' AND TG_OP = 'UPDATE' AND OLD.status NOT IN ('eligible', 'active', 'completed') THEN
    RAISE EXCEPTION 'a revoked or expired promotion cannot be restarted' USING ERRCODE = '23514';
  END IF;
  IF NEW.status = 'active' AND (TG_OP = 'INSERT' OR OLD.status = 'eligible') THEN
    IF NEW.activated_at IS NULL OR NEW.expires_at IS DISTINCT FROM NEW.activated_at + interval '336 hours' THEN
      RAISE EXCEPTION 'the promotion lasts exactly 14 days from its start' USING ERRCODE = '23514';
    END IF;
    v_reasons := public.intro_promo_eligibility(NEW.user_id, NEW.linked_user_ids);
    IF cardinality(v_reasons) > 0 THEN
      RAISE EXCEPTION 'promotion cannot start: %', array_to_string(v_reasons, ',') USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.promotion_enrollments_no_restart()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF OLD.activated_at IS NULL THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'a promotion that has started cannot be deleted' USING ERRCODE = '23514';
  END IF;
  IF NEW.activated_at IS DISTINCT FROM OLD.activated_at OR NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
    RAISE EXCEPTION 'the promotion window cannot change once it has started' USING ERRCODE = '23514';
  END IF;
  IF NEW.status = 'eligible' THEN
    RAISE EXCEPTION 'a promotion that has started cannot become eligible again' USING ERRCODE = '23514';
  END IF;
  IF NEW.program IS DISTINCT FROM OLD.program OR (NEW.user_id IS DISTINCT FROM OLD.user_id AND NEW.user_id IS NOT NULL) THEN
    RAISE EXCEPTION 'a promotion that has started cannot be moved to another seller or program' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.promotion_enrollments_once_per_seller()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE v_other uuid;
BEGIN
  -- One enrollment decision at a time per promotion, so two simultaneous enrollments cannot both pass.
  PERFORM pg_advisory_xact_lock(hashtextextended('promotion_enrollments:' || NEW.program, 0));
  SELECT e.id INTO v_other
    FROM public.promotion_enrollments e
   WHERE e.program = NEW.program AND e.id <> NEW.id
     AND ( (NEW.user_id IS NOT NULL AND (e.user_id = NEW.user_id OR NEW.user_id = ANY(e.linked_user_ids)))
        OR (e.user_id IS NOT NULL AND e.user_id = ANY(NEW.linked_user_ids))
        OR e.linked_user_ids && NEW.linked_user_ids
        OR e.identity_keys && NEW.identity_keys )
   LIMIT 1;
  IF v_other IS NOT NULL THEN
    RAISE EXCEPTION 'promotion already given to this seller (enrollment %)', v_other USING ERRCODE = '23505';
  END IF;
  RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.return_intro_promo_allowance()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE u public.promotion_order_usage%ROWTYPE; v_ended boolean; v_full boolean; v_amount bigint; v_refunded bigint; v_target bigint; v_delta bigint;
BEGIN
  v_ended := NEW.payment_status IN ('cancelled', 'canceled', 'expired', 'failed', 'refunded')
             OR coalesce(NEW.status, '') IN ('cancelled', 'canceled', 'refunded');
  IF NOT (v_ended OR NEW.refunded_at IS NOT NULL OR coalesce(NEW.refunded_amount, 0) > 0) THEN RETURN NEW; END IF;
  BEGIN
    SELECT * INTO u FROM public.promotion_order_usage WHERE order_id = NEW.id FOR UPDATE;
    IF NOT FOUND THEN RETURN NEW; END IF;
    IF u.status = 'reserved' THEN
      IF v_ended THEN PERFORM public.intro_promo_release_reservation(NEW.id, 'checkout_ended'); END IF;
      RETURN NEW;
    END IF;
    IF u.status <> 'applied' THEN RETURN NEW; END IF;
    v_amount := round(coalesce(NEW.amount, 0) * 100)::bigint;
    v_refunded := round(coalesce(NEW.refunded_amount, 0) * 100)::bigint;
    v_full := v_ended OR v_refunded = 0 OR v_amount <= 0 OR v_refunded >= v_amount;
    v_target := CASE WHEN v_full THEN u.promo_cents ELSE floor(u.promo_cents::numeric * v_refunded / v_amount)::bigint END;
    v_delta := v_target - u.returned_cents;
    IF v_delta <= 0 THEN RETURN NEW; END IF;
    UPDATE public.promotion_order_usage SET returned_cents = v_target,
      status = CASE WHEN v_target >= promo_cents THEN 'returned' ELSE 'applied' END, updated_at = now() WHERE order_id = NEW.id;
    UPDATE public.promotion_enrollments SET used_cents = GREATEST(0, used_cents - v_delta),
      status = CASE WHEN status = 'completed' AND expires_at > now() THEN 'active' ELSE status END WHERE id = u.enrollment_id;
    INSERT INTO public.promotion_enrollment_events (enrollment_id, user_id, action, details)
    VALUES (u.enrollment_id, u.seller_id, 'allowance_returned', jsonb_build_object('order_id', NEW.id, 'promo_cents', v_delta, 'partial', NOT v_full));
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'intro promotion allowance return skipped for order %: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END $function$
;
