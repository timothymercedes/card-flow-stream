CREATE OR REPLACE FUNCTION public.intro_promo_eligibility(_user_id uuid, _linked uuid[] DEFAULT '{}'::uuid[])
RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $fn$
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
END $fn$;