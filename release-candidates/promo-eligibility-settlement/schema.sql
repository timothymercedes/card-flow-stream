-- Seller launch promotion: eligibility at activation, linked-account history, reserve-then-finalize on payment,
-- payment-time 14-day test, scope, proportional refund returns. Rate, length and cap are unchanged.
-- Undo with release-candidates/promo-eligibility-settlement/rollback.sql (keeps every record).

ALTER TABLE public.promotion_enrollments ADD COLUMN IF NOT EXISTS reserved_cents bigint NOT NULL DEFAULT 0;
ALTER TABLE public.promotion_enrollments ADD CONSTRAINT promotion_enrollments_reserved_cents_check CHECK (reserved_cents >= 0);
ALTER TABLE public.promotion_enrollments ADD CONSTRAINT promotion_enrollments_within_cap CHECK (used_cents + reserved_cents <= cap_cents) NOT VALID;

ALTER TABLE public.promotion_order_usage ADD COLUMN IF NOT EXISTS returned_cents bigint NOT NULL DEFAULT 0;
ALTER TABLE public.promotion_order_usage ADD COLUMN IF NOT EXISTS reason text;
ALTER TABLE public.promotion_order_usage ADD COLUMN IF NOT EXISTS finalized_at timestamptz;
UPDATE public.promotion_order_usage SET returned_cents = promo_cents WHERE status = 'returned' AND returned_cents = 0;
ALTER TABLE public.promotion_order_usage DROP CONSTRAINT IF EXISTS promotion_order_usage_status_check;
ALTER TABLE public.promotion_order_usage ADD CONSTRAINT promotion_order_usage_status_check
  CHECK (status = ANY (ARRAY['reserved'::text, 'applied'::text, 'released'::text, 'lapsed'::text, 'returned'::text]));
CREATE INDEX IF NOT EXISTS promotion_order_usage_reserved_idx ON public.promotion_order_usage (enrollment_id) WHERE status = 'reserved';

-- Reasons a seller cannot start the promotion; empty means eligible. Server-only.
CREATE OR REPLACE FUNCTION public.intro_promo_eligibility(_user_id uuid, _linked uuid[] DEFAULT '{}'::uuid[])
RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $fn$
DECLARE p record; r text[] := '{}'::text[]; v_ids uuid[];
BEGIN
  IF _user_id IS NULL THEN RETURN ARRAY['no_account']; END IF;
  SELECT is_seller, seller_status, verification_status, stripe_account_id, stripe_charges_enabled, stripe_payouts_enabled
    INTO p FROM public.profiles WHERE id = _user_id;
  IF NOT FOUND THEN RETURN ARRAY['no_account']; END IF;
  IF NOT (coalesce(p.is_seller, false) AND p.seller_status = 'approved') THEN r := r || 'seller_not_approved'; END IF;
  IF coalesce(p.verification_status, '') NOT IN ('approved', 'verified') THEN r := r || 'identity_not_verified'; END IF;
  IF p.stripe_account_id IS NULL OR NOT coalesce(p.stripe_charges_enabled, false) OR NOT coalesce(p.stripe_payouts_enabled, false) THEN
    r := r || 'payout_not_ready';
  END IF;
  v_ids := array_append(coalesce(_linked, '{}'::uuid[]), _user_id);
  IF EXISTS (SELECT 1 FROM public.orders o WHERE o.seller_id = ANY (v_ids) AND o.payment_status = 'paid'
               AND coalesce(o.status, '') NOT IN ('cancelled', 'canceled', 'refunded')
               AND coalesce(o.refunded_amount, 0) < coalesce(o.amount, 0)) THEN
    r := r || 'has_prior_sales';
  END IF;
  RETURN r;
END $fn$;

-- The terms cannot be edited on a record, and the clock starts only for a qualifying seller.
CREATE OR REPLACE FUNCTION public.promotion_enrollments_activation_gate()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $fn$
DECLARE v_reasons text[];
BEGIN
  IF NEW.program <> 'intro_3pct' THEN RETURN NEW; END IF;
  IF NEW.rate_bps <> 300 OR NEW.cap_cents <> 300000 THEN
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
END $fn$;
DROP TRIGGER IF EXISTS promotion_enrollments_activation_gate ON public.promotion_enrollments;
CREATE TRIGGER promotion_enrollments_activation_gate BEFORE INSERT OR UPDATE ON public.promotion_enrollments
  FOR EACH ROW EXECUTE FUNCTION public.promotion_enrollments_activation_gate();

-- Gives back one held (not yet paid) amount. Caller holds the usage row lock.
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

-- Checkout: hold part of the allowance and quote the commission. Nothing counts as used until payment.
CREATE OR REPLACE FUNCTION public.apply_intro_promo_commission(_order_id uuid, _seller_id uuid, _sale_cents bigint, _standard_commission_cents bigint, _at timestamp with time zone DEFAULT now())
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
DECLARE u public.promotion_order_usage%ROWTYPE; e public.promotion_enrollments%ROWTYPE; o record; s record;
        v_found boolean; v_sale bigint; v_promo bigint; v_comm bigint;
BEGIN
  SELECT * INTO u FROM public.promotion_order_usage WHERE order_id = _order_id FOR UPDATE;
  v_found := FOUND;
  IF v_found AND u.status IN ('reserved', 'applied') THEN RETURN u.commission_cents; END IF;
  IF v_found AND u.status IN ('lapsed', 'returned') THEN RETURN _standard_commission_cents; END IF;
  IF _sale_cents <= 0 THEN RETURN _standard_commission_cents; END IF;

  -- Scope: Marketplace, Live Auction and Local Pickup merchandise. PB Hub, PB Bazaar and Vault offers are excluded.
  SELECT ord.seller_id, ord.buyer_id, ord.payment_status, ord.paid_at, ord.amount, ord.shipping_amount, ord.vault_offer_id, l.channel
    INTO o FROM public.orders ord LEFT JOIN public.listings l ON l.id = ord.listing_id WHERE ord.id = _order_id;
  IF NOT FOUND OR o.seller_id <> _seller_id OR o.vault_offer_id IS NOT NULL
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
END $fn$;

-- Payment succeeded: the held amount becomes used only when the payment is inside the 14 days. Idempotent per order.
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

-- Runs as the order becomes paid. Corrects the order's commission when the quoted promotional rate no longer applies.
-- Swallows its own failure so it can never block a payment; intro_promo_finalize can be run again afterwards.
CREATE OR REPLACE FUNCTION public.orders_finalize_intro_promo()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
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
END $fn$;
DROP TRIGGER IF EXISTS orders_finalize_intro_promo ON public.orders;
CREATE TRIGGER orders_finalize_intro_promo BEFORE UPDATE OF payment_status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.orders_finalize_intro_promo();

-- Unpaid checkout ended, or a paid sale was refunded (fully or in part).
CREATE OR REPLACE FUNCTION public.return_intro_promo_allowance()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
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
END $fn$;
DROP TRIGGER IF EXISTS orders_return_intro_promo ON public.orders;
CREATE TRIGGER orders_return_intro_promo AFTER UPDATE OF payment_status, refunded_at, refunded_amount, status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.return_intro_promo_allowance();

-- The weekly commission hold was released (deleted, failed, expired or 30 minutes unpaid): give the held allowance back too.
CREATE OR REPLACE FUNCTION public.commission_allocation_release_intro_promo()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
BEGIN
  BEGIN
    PERFORM public.intro_promo_release_reservation(NEW.order_id, 'checkout_released');
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'intro promotion reservation release skipped for order %: %', NEW.order_id, SQLERRM;
  END;
  RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS commission_allocation_release_intro_promo ON public.seller_commission_allocations;
CREATE TRIGGER commission_allocation_release_intro_promo AFTER UPDATE OF status ON public.seller_commission_allocations
  FOR EACH ROW WHEN (NEW.status = 'released' AND OLD.status IS DISTINCT FROM 'released')
  EXECUTE FUNCTION public.commission_allocation_release_intro_promo();

-- Records that another account belongs to the same person, so both share one allowance. Server-only.
CREATE OR REPLACE FUNCTION public.intro_promo_link_account(_enrollment_id uuid, _user_id uuid, _source text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
DECLARE e public.promotion_enrollments%ROWTYPE;
BEGIN
  SELECT * INTO e FROM public.promotion_enrollments WHERE id = _enrollment_id FOR UPDATE;
  IF NOT FOUND OR _user_id IS NULL OR e.user_id = _user_id OR _user_id = ANY (e.linked_user_ids) THEN RETURN false; END IF;
  UPDATE public.promotion_enrollments SET linked_user_ids = array_append(linked_user_ids, _user_id) WHERE id = _enrollment_id;
  INSERT INTO public.promotion_enrollment_events (enrollment_id, user_id, action, details)
  VALUES (_enrollment_id, _user_id, 'account_linked', jsonb_build_object('source', _source));
  RETURN true;
END $fn$;

-- Staff confirmed two accounts are the same person: keep one promotion history for both.
CREATE OR REPLACE FUNCTION public.account_link_review_sync_promotion()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
DECLARE ea public.promotion_enrollments%ROWTYPE; eb public.promotion_enrollments%ROWTYPE; fa boolean; fb boolean; v_later uuid; v_later_user uuid;
BEGIN
  IF NEW.status <> 'confirmed_duplicate' OR (TG_OP = 'UPDATE' AND OLD.status = 'confirmed_duplicate') THEN RETURN NEW; END IF;
  BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended('promotion_enrollments:intro_3pct', 0));
    SELECT * INTO ea FROM public.promotion_enrollments WHERE program = 'intro_3pct' AND (user_id = NEW.user_a OR NEW.user_a = ANY (linked_user_ids)) ORDER BY created_at LIMIT 1;
    fa := FOUND;
    SELECT * INTO eb FROM public.promotion_enrollments WHERE program = 'intro_3pct' AND (user_id = NEW.user_b OR NEW.user_b = ANY (linked_user_ids)) ORDER BY created_at LIMIT 1;
    fb := FOUND;
    IF fa AND NOT fb THEN PERFORM public.intro_promo_link_account(ea.id, NEW.user_b, 'link_review');
    ELSIF fb AND NOT fa THEN PERFORM public.intro_promo_link_account(eb.id, NEW.user_a, 'link_review');
    ELSIF fa AND fb AND ea.id <> eb.id THEN
      IF ea.created_at <= eb.created_at THEN v_later := eb.id; v_later_user := eb.user_id; ELSE v_later := ea.id; v_later_user := ea.user_id; END IF;
      INSERT INTO public.promotion_enrollment_events (enrollment_id, user_id, action, details)
      VALUES (v_later, v_later_user, 'duplicate_person_found', jsonb_build_object('other_enrollment_id', CASE WHEN v_later = ea.id THEN eb.id ELSE ea.id END, 'link_review_id', NEW.id));
      -- A second promotion that has not started is withdrawn; one that already started is left for a person to decide.
      UPDATE public.promotion_enrollments SET status = 'revoked', note = coalesce(note || ' | ', '') || 'Withdrawn: same person as another enrollment'
       WHERE id = v_later AND status = 'eligible';
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'promotion link sync skipped for review %: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS account_link_review_sync_promotion ON public.account_link_reviews;
CREATE TRIGGER account_link_review_sync_promotion AFTER INSERT OR UPDATE OF status ON public.account_link_reviews
  FOR EACH ROW EXECUTE FUNCTION public.account_link_review_sync_promotion();

REVOKE ALL ON FUNCTION public.intro_promo_eligibility(uuid, uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.intro_promo_release_reservation(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.intro_promo_finalize(uuid, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.intro_promo_link_account(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.apply_intro_promo_commission(uuid, uuid, bigint, bigint, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.orders_finalize_intro_promo() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.return_intro_promo_allowance() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.commission_allocation_release_intro_promo() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.account_link_review_sync_promotion() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.promotion_enrollments_activation_gate() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.intro_promo_eligibility(uuid, uuid[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.intro_promo_release_reservation(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.intro_promo_finalize(uuid, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.intro_promo_link_account(uuid, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.apply_intro_promo_commission(uuid, uuid, bigint, bigint, timestamptz) TO service_role;