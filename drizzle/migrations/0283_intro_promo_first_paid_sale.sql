-- New Seller Launch Promotion, Owner directive Dec 22 2026:
--   5% (the rate kept on each enrollment); the period starts with the seller's first paid sale, not with approval;
--   at least 14 days; when fewer than 15 eligible successful payments exist after the 14 days it continues until the 15th;
--   $3,000 of eligible merchandise is the absolute limit and overrides every extension; once per verified person or business.
-- An enrollment approved under the earlier rule (14 days from approval) keeps that rule and its rate unchanged.
-- Replaces seven existing steps (bodies otherwise identical to the live ones) and adds four; removes and rewrites no record.

ALTER TABLE public.promotion_enrollments ADD COLUMN IF NOT EXISTS first_sale_at timestamptz;
ALTER TABLE public.promotion_enrollments ADD COLUMN IF NOT EXISTS first_sale_order_id uuid;
ALTER TABLE public.promotion_enrollments ADD COLUMN IF NOT EXISTS min_sales integer NOT NULL DEFAULT 15;
COMMENT ON COLUMN public.promotion_enrollments.first_sale_at IS 'When the first paid sale started the 14 days. NULL with expires_at NULL: approved, waiting for the first sale. NULL with expires_at set: enrolled under the earlier rule (14 days from approval).';
COMMENT ON COLUMN public.promotion_enrollments.expires_at IS 'End of the guaranteed 14 days. Under the first-sale rule the offer continues after it until min_sales eligible paid sales exist (delivery not required); cap_cents always ends it.';

-- Completed sales of an enrollment: successfully paid from the first sale on (delivery is not required), not cancelled or
-- fully refunded, real merchandise from Marketplace or Live (no PB Hub / PB Bazaar, no giveaway), bought by someone other
-- than the seller or a linked account, with no open dispute and not removed by a fraud review.
CREATE OR REPLACE FUNCTION public.intro_promo_completed_sales(_enrollment_id uuid, _at timestamptz DEFAULT now()) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $fn$
  SELECT count(*)::int
    FROM public.promotion_enrollments e
    JOIN public.orders o ON (o.seller_id = e.user_id OR o.seller_id = ANY (e.linked_user_ids))
    LEFT JOIN public.listings l ON l.id = o.listing_id
   WHERE e.id = _enrollment_id AND e.first_sale_at IS NOT NULL
     AND o.payment_status = 'paid' AND (o.id = e.first_sale_order_id OR o.paid_at >= e.first_sale_at)
     AND coalesce(o.paid_at, e.first_sale_at) <= _at
     AND coalesce(o.status, '') NOT IN ('cancelled', 'canceled', 'refunded')
     AND coalesce(o.refunded_amount, 0) < coalesce(o.amount, 0)
     AND public.order_merch_cents(o.amount, o.shipping_amount) > 0
     AND NOT coalesce(o.company_retail, false) AND NOT coalesce(o.is_giveaway, false)
     AND (l.channel IS NULL OR l.channel = 'marketplace')
     AND o.buyer_id IS NOT NULL AND o.buyer_id <> o.seller_id AND o.buyer_id IS DISTINCT FROM e.user_id AND NOT (o.buyer_id = ANY (e.linked_user_ids))
     AND NOT EXISTS (SELECT 1 FROM public.disputes d WHERE d.order_id = o.id AND d.lifecycle_status IN ('opened', 'evidence_pending', 'under_review', 'escalated'))
     AND NOT EXISTS (SELECT 1 FROM public.seller_tier_excluded_orders x WHERE x.order_id = o.id)
$fn$;

-- Whether the offer period is open at a moment. The $3,000 limit is checked separately by every caller and always wins.
CREATE OR REPLACE FUNCTION public.intro_promo_open(_enrollment_id uuid, _at timestamptz DEFAULT now()) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $fn$
  SELECT coalesce((SELECT e.activated_at IS NOT NULL AND e.activated_at <= _at AND CASE
           WHEN e.first_sale_at IS NULL AND e.expires_at IS NOT NULL THEN _at < e.expires_at   -- earlier rule: 14 days from approval, no extension
           WHEN e.first_sale_at IS NULL THEN true                                              -- approved, waiting for the first paid sale
           ELSE _at < e.expires_at OR public.intro_promo_completed_sales(e.id, _at) < e.min_sales END
      FROM public.promotion_enrollments e WHERE e.id = _enrollment_id), false)
$fn$;

-- The first paid sale starts the 14 days, once. A purchase by the seller or a linked account, PB Hub / PB Bazaar, a giveaway
-- or an order without merchandise never starts them.
CREATE OR REPLACE FUNCTION public.intro_promo_start_clock(_order_id uuid, _paid_at timestamptz) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
DECLARE o record; e public.promotion_enrollments%ROWTYPE;
BEGIN
  IF _paid_at IS NULL THEN RETURN NULL; END IF;
  SELECT ord.seller_id, ord.buyer_id, ord.amount, ord.shipping_amount, ord.company_retail, ord.is_giveaway, l.channel
    INTO o FROM public.orders ord LEFT JOIN public.listings l ON l.id = ord.listing_id WHERE ord.id = _order_id;
  IF NOT FOUND OR (o.channel IS NOT NULL AND o.channel <> 'marketplace') OR coalesce(o.company_retail, false) OR coalesce(o.is_giveaway, false)
     OR public.order_merch_cents(o.amount, o.shipping_amount) <= 0 OR o.buyer_id IS NULL OR o.buyer_id = o.seller_id THEN RETURN NULL; END IF;
  SELECT * INTO e FROM public.promotion_enrollments
   WHERE program = 'intro_3pct' AND status = 'active' AND (user_id = o.seller_id OR o.seller_id = ANY (linked_user_ids))
     AND activated_at <= _paid_at AND first_sale_at IS NULL AND expires_at IS NULL
   ORDER BY activated_at LIMIT 1 FOR UPDATE;
  IF NOT FOUND OR o.buyer_id = e.user_id OR o.buyer_id = ANY (e.linked_user_ids) THEN RETURN NULL; END IF;
  UPDATE public.promotion_enrollments SET first_sale_at = _paid_at, first_sale_order_id = _order_id, expires_at = _paid_at + interval '336 hours' WHERE id = e.id;
  INSERT INTO public.promotion_enrollment_events (enrollment_id, user_id, action, details)
  VALUES (e.id, o.seller_id, 'period_started', jsonb_build_object('order_id', _order_id, 'first_sale_at', _paid_at, 'minimum_ends_at', _paid_at + interval '336 hours'));
  RETURN e.id;
END $fn$;

-- What Seller Hub and the staff screen show: one answer worked out by the same steps that decide the fee.
CREATE OR REPLACE FUNCTION public.intro_promo_progress(_seller_id uuid, _at timestamptz DEFAULT now()) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $fn$
  SELECT jsonb_build_object('enrollment_id', e.id, 'status', e.status, 'rate_bps', e.rate_bps, 'cap_cents', e.cap_cents, 'used_cents', e.used_cents,
           'reserved_cents', e.reserved_cents, 'activated_at', e.activated_at, 'first_sale_at', e.first_sale_at, 'minimum_ends_at', e.expires_at,
           'min_sales', e.min_sales, 'completed_sales', public.intro_promo_completed_sales(e.id, _at),
           'first_sale_rule', NOT (e.first_sale_at IS NULL AND e.expires_at IS NOT NULL),
           'open', e.status = 'active' AND public.intro_promo_open(e.id, _at))
    FROM public.promotion_enrollments e
   WHERE e.program = 'intro_3pct' AND (e.user_id = _seller_id OR _seller_id = ANY (e.linked_user_ids))
   ORDER BY e.created_at DESC LIMIT 1
$fn$;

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
     -- An already-paid Live order must not count itself before its own fee is chosen: immediately before this payment
     -- there must still be room under the 15-sale rule. Ordinary unpaid checkouts are evaluated at the checkout moment.
     AND public.intro_promo_open(id, CASE WHEN o.payment_status = 'paid' AND o.paid_at IS NOT NULL
       THEN o.paid_at - interval '1 microsecond' ELSE _at END)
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

CREATE OR REPLACE FUNCTION public.intro_promo_rate_bps(_seller_id uuid, _at timestamp with time zone DEFAULT now())
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT e.rate_bps FROM public.promotion_enrollments e
  WHERE e.program = 'intro_3pct' AND e.status = 'active' AND (e.user_id = _seller_id OR _seller_id = ANY (e.linked_user_ids))
    AND public.intro_promo_open(e.id, _at)
  ORDER BY e.activated_at LIMIT 1 $function$
;

CREATE OR REPLACE FUNCTION public.intro_promo_finalize(_order_id uuid, _paid_at timestamp with time zone)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE u public.promotion_order_usage%ROWTYPE; e public.promotion_enrollments%ROWTYPE; v_promo bigint; v_comm bigint; v_reason text;
        v_already_paid boolean; v_open_at timestamptz;
BEGIN
  SELECT * INTO u FROM public.promotion_order_usage WHERE order_id = _order_id FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF u.status IN ('applied', 'returned') THEN RETURN u.commission_cents; END IF;
  IF u.status = 'lapsed' THEN RETURN u.standard_commission_cents; END IF;
  -- The first paid sale starts the 14 days (enrollments under the first-sale rule only; it does nothing afterwards).
  PERFORM public.intro_promo_start_clock(_order_id, _paid_at);
  SELECT * INTO e FROM public.promotion_enrollments WHERE id = u.enrollment_id FOR UPDATE;
  -- In the ordinary payment trigger the stored order is still unpaid. An already-paid Live order is stored as paid, so
  -- evaluate its period immediately before its own payment; otherwise the 15th sale would refuse its own promotional fee.
  SELECT ord.payment_status = 'paid' INTO v_already_paid FROM public.orders ord WHERE ord.id = _order_id;
  v_open_at := CASE WHEN coalesce(v_already_paid, false) AND _paid_at IS NOT NULL THEN _paid_at - interval '1 microsecond' ELSE _paid_at END;
  IF u.status = 'reserved' THEN
    UPDATE public.promotion_enrollments SET reserved_cents = GREATEST(0, reserved_cents - u.promo_cents) WHERE id = e.id;
    e.reserved_cents := GREATEST(0, e.reserved_cents - u.promo_cents);
  END IF;
  IF e.status NOT IN ('active', 'completed') THEN v_promo := 0; v_reason := 'promotion_ended';
  ELSIF NOT public.intro_promo_open(e.id, v_open_at) THEN v_promo := 0;
    v_reason := CASE WHEN e.first_sale_at IS NULL THEN 'paid_after_14_days' ELSE 'offer_period_ended' END;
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
    PERFORM public.intro_promo_start_clock(NEW.id, coalesce(NEW.paid_at, now()));
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'intro promotion start skipped for order %: %', NEW.id, SQLERRM;
  END;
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
      status = CASE WHEN status = 'completed' AND public.intro_promo_open(id, now()) THEN 'active' ELSE status END WHERE id = u.enrollment_id;
    INSERT INTO public.promotion_enrollment_events (enrollment_id, user_id, action, details)
    VALUES (u.enrollment_id, u.seller_id, 'allowance_returned', jsonb_build_object('order_id', NEW.id, 'promo_cents', v_delta, 'partial', NOT v_full));
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'intro promotion allowance return skipped for order %: %', NEW.id, SQLERRM;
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
    IF v_rate IS NULL OR NEW.rate_bps IS DISTINCT FROM v_rate OR NEW.cap_cents <> 300000 OR NEW.min_sales <> 15 THEN
      RAISE EXCEPTION 'the promotion rate and limit are fixed' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.rate_bps IS DISTINCT FROM OLD.rate_bps OR NEW.cap_cents IS DISTINCT FROM OLD.cap_cents OR NEW.min_sales IS DISTINCT FROM OLD.min_sales THEN
    -- An enrollment keeps the rate and limit it was given for good.
    RAISE EXCEPTION 'the promotion rate and limit are fixed' USING ERRCODE = '23514';
  END IF;
  IF NEW.status = 'active' AND TG_OP = 'UPDATE' AND OLD.status NOT IN ('eligible', 'active', 'completed') THEN
    RAISE EXCEPTION 'a revoked or expired promotion cannot be restarted' USING ERRCODE = '23514';
  END IF;
  IF NEW.status = 'active' AND (TG_OP = 'INSERT' OR OLD.status = 'eligible') THEN
    -- Approval no longer starts the 14 days: they start with the seller's first paid sale (intro_promo_start_clock).
    IF NEW.activated_at IS NULL OR NEW.expires_at IS NOT NULL OR NEW.first_sale_at IS NOT NULL OR NEW.first_sale_order_id IS NOT NULL THEN
      RAISE EXCEPTION 'the promotion period starts with the first paid sale' USING ERRCODE = '23514';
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
  IF NEW.activated_at IS DISTINCT FROM OLD.activated_at THEN
    RAISE EXCEPTION 'the promotion window cannot change once it has started' USING ERRCODE = '23514';
  END IF;
  IF OLD.first_sale_at IS NULL AND OLD.expires_at IS NULL AND NEW.first_sale_at IS NOT NULL THEN
    -- The one permitted change: the first paid sale starts exactly 14 days.
    IF NEW.first_sale_order_id IS NULL OR NEW.first_sale_at < OLD.activated_at OR NEW.expires_at IS DISTINCT FROM NEW.first_sale_at + interval '336 hours' THEN
      RAISE EXCEPTION 'the promotion lasts at least exactly 14 days from the first paid sale' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.expires_at IS DISTINCT FROM OLD.expires_at OR NEW.first_sale_at IS DISTINCT FROM OLD.first_sale_at
        OR NEW.first_sale_order_id IS DISTINCT FROM OLD.first_sale_order_id THEN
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

-- The shared database gives new functions to browsers by default: take that away by name.
REVOKE ALL ON FUNCTION public.intro_promo_completed_sales(uuid, timestamptz), public.intro_promo_open(uuid, timestamptz),
  public.intro_promo_start_clock(uuid, timestamptz), public.intro_promo_progress(uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.intro_promo_completed_sales(uuid, timestamptz), public.intro_promo_open(uuid, timestamptz),
  public.intro_promo_start_clock(uuid, timestamptz), public.intro_promo_progress(uuid, timestamptz) TO service_role;
