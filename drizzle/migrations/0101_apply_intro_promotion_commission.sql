CREATE TABLE public.promotion_order_usage (
  order_id uuid PRIMARY KEY,
  enrollment_id uuid NOT NULL REFERENCES public.promotion_enrollments(id) ON DELETE RESTRICT,
  seller_id uuid NOT NULL,
  sale_cents bigint NOT NULL,
  promo_cents bigint NOT NULL,
  standard_commission_cents bigint NOT NULL,
  commission_cents bigint NOT NULL,
  status text NOT NULL DEFAULT 'applied' CHECK (status IN ('applied','returned')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.promotion_order_usage TO service_role;
ALTER TABLE public.promotion_order_usage ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.apply_intro_promo_commission(_order_id uuid, _seller_id uuid, _sale_cents bigint, _standard_commission_cents bigint, _at timestamptz DEFAULT now())
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE u public.promotion_order_usage%ROWTYPE; e public.promotion_enrollments%ROWTYPE; v_promo bigint; v_comm bigint;
BEGIN
  SELECT * INTO u FROM public.promotion_order_usage WHERE order_id = _order_id FOR UPDATE;
  IF FOUND AND u.status = 'applied' THEN RETURN u.commission_cents; END IF;
  IF _sale_cents <= 0 THEN RETURN _standard_commission_cents; END IF;
  SELECT * INTO e FROM public.promotion_enrollments
   WHERE program = 'intro_3pct' AND status = 'active' AND (user_id = _seller_id OR _seller_id = ANY(linked_user_ids))
     AND activated_at <= _at AND expires_at > _at
   ORDER BY activated_at LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN RETURN _standard_commission_cents; END IF;
  v_promo := LEAST(_sale_cents, GREATEST(0, e.cap_cents - e.used_cents));
  IF v_promo = 0 THEN RETURN _standard_commission_cents; END IF;
  v_comm := round(v_promo * e.rate_bps / 10000.0)::bigint
          + round(_standard_commission_cents::numeric * (_sale_cents - v_promo) / _sale_cents)::bigint;
  INSERT INTO public.promotion_order_usage (order_id, enrollment_id, seller_id, sale_cents, promo_cents, standard_commission_cents, commission_cents, status)
  VALUES (_order_id, e.id, _seller_id, _sale_cents, v_promo, _standard_commission_cents, v_comm, 'applied')
  ON CONFLICT (order_id) DO UPDATE SET enrollment_id = EXCLUDED.enrollment_id, sale_cents = EXCLUDED.sale_cents, promo_cents = EXCLUDED.promo_cents,
    standard_commission_cents = EXCLUDED.standard_commission_cents, commission_cents = EXCLUDED.commission_cents, status = 'applied', updated_at = now();
  UPDATE public.promotion_enrollments SET used_cents = used_cents + v_promo,
    status = CASE WHEN used_cents + v_promo >= cap_cents THEN 'completed' ELSE status END WHERE id = e.id;
  UPDATE public.seller_commission_allocations SET commission_cents = v_comm, updated_at = now() WHERE order_id = _order_id;
  INSERT INTO public.promotion_enrollment_events (enrollment_id, user_id, action, details)
  VALUES (e.id, _seller_id, 'sale_applied', jsonb_build_object('order_id', _order_id, 'promo_cents', v_promo, 'commission_cents', v_comm, 'standard_commission_cents', _standard_commission_cents));
  RETURN v_comm;
END $$;
REVOKE ALL ON FUNCTION public.apply_intro_promo_commission(uuid, uuid, bigint, bigint, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_intro_promo_commission(uuid, uuid, bigint, bigint, timestamptz) TO service_role;

CREATE OR REPLACE FUNCTION public.return_intro_promo_allowance()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE u public.promotion_order_usage%ROWTYPE;
BEGIN
  IF NOT (NEW.refunded_at IS NOT NULL OR NEW.payment_status IN ('cancelled','canceled','expired','failed','refunded')
          OR coalesce(NEW.status,'') IN ('cancelled','canceled','refunded')) THEN RETURN NEW; END IF;
  SELECT * INTO u FROM public.promotion_order_usage WHERE order_id = NEW.id AND status = 'applied' FOR UPDATE;
  IF NOT FOUND THEN RETURN NEW; END IF;
  UPDATE public.promotion_order_usage SET status = 'returned', updated_at = now() WHERE order_id = NEW.id;
  UPDATE public.promotion_enrollments SET used_cents = GREATEST(0, used_cents - u.promo_cents),
    status = CASE WHEN status = 'completed' AND expires_at > now() THEN 'active' ELSE status END WHERE id = u.enrollment_id;
  INSERT INTO public.promotion_enrollment_events (enrollment_id, user_id, action, details)
  VALUES (u.enrollment_id, u.seller_id, 'allowance_returned', jsonb_build_object('order_id', NEW.id, 'promo_cents', u.promo_cents));
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.return_intro_promo_allowance() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER orders_return_intro_promo AFTER UPDATE OF payment_status, refunded_at, status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.return_intro_promo_allowance();