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
