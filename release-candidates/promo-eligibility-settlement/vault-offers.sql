-- Owner decision Dec 12 2026: accepted Vault offer sales qualify for the launch promotion.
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
