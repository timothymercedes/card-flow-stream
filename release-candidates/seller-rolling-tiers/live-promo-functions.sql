-- The live promotion steps this package relies on, copied unchanged from the applied candidates. run.sh checks each
-- against live-hashes.txt (read from the live database on Dec 17 2026), so the rehearsal runs what really runs.
CREATE FUNCTION public.order_merch_cents(_amount numeric, _shipping numeric)
RETURNS bigint LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT GREATEST(0, round(coalesce(_amount,0)*100)::bigint - round(coalesce(_shipping,0)*100)::bigint)
$$;
CREATE OR REPLACE FUNCTION public.intro_promo_release_reservation(_order_id uuid, _reason text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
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
END $fn$;
CREATE OR REPLACE FUNCTION public.intro_promo_finalize(_order_id uuid, _paid_at timestamp with time zone)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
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
END $fn$;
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
END $function$;
