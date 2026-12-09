-- REVIEW CANDIDATE ONLY. Paying for an accepted Vault offer, and making sure a hold can never be stranded (item 6).
-- An accepted Vault offer is paid through ONE ordinary unpaid order for exactly the agreed amount (plus shipping),
-- so sales tax, shipping, commission, VIP rules, receipts, refunds and disputes are the existing Marketplace ones;
-- nothing is copied. The order may be created only by the server, only while the hold is alive.
-- Lock order everywhere: the order, then the items (by id), then the offer.

-- Gives the held items back. Server only.
--  _buyer_id        the verified signed-in buyer when the buyer cancels (NULL for the timed release)
--  _expected_intent the payment the server has just confirmed cancelled (NULL when none was started); if the order
--                   now carries a different payment, a checkout began meanwhile and nothing is released.
CREATE FUNCTION public.release_vault_offer(_offer_id uuid, _reason text, _buyer_id uuid DEFAULT NULL, _expected_intent text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE o public.vault_offers; n integer; r record;
BEGIN
  IF _reason NOT IN ('cancelled', 'expired') THEN RAISE EXCEPTION 'unknown reason'; END IF;
  PERFORM 1 FROM public.orders x WHERE x.vault_offer_id = _offer_id ORDER BY x.id FOR UPDATE;
  PERFORM 1 FROM public.vault_cards v WHERE v.id IN (SELECT i.card_id FROM public.vault_offer_items i WHERE i.offer_id = _offer_id) ORDER BY v.id FOR UPDATE;
  SELECT * INTO o FROM public.vault_offers WHERE id = _offer_id FOR UPDATE;
  IF NOT FOUND OR o.status <> 'accepted' THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_accepted'); END IF;
  IF _buyer_id IS NOT NULL AND _buyer_id <> o.buyer_id THEN RAISE EXCEPTION 'Only the buyer can cancel this offer' USING ERRCODE = '42501'; END IF;
  IF o.paid_at IS NOT NULL OR EXISTS (SELECT 1 FROM public.vault_cards v WHERE v.reserved_offer_id = o.id AND coalesce(v.is_sold, false)) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'already_paid');
  END IF;
  IF _reason = 'expired' AND o.payment_due_at > now() THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_due'); END IF;
  FOR r IN SELECT x.payment_status, x.stripe_payment_intent_id FROM public.orders x WHERE x.vault_offer_id = o.id LOOP
    IF r.payment_status NOT IN ('awaiting_payment', 'failed') THEN RETURN jsonb_build_object('ok', false, 'reason', 'already_paid'); END IF;
    -- A failed payment holds nothing back; a payment still in progress does, until the server confirms it was cancelled.
    IF r.payment_status = 'awaiting_payment' AND r.stripe_payment_intent_id IS DISTINCT FROM _expected_intent THEN RETURN jsonb_build_object('ok', false, 'reason', 'payment_started'); END IF;
  END LOOP;
  UPDATE public.vault_offers SET status = _reason, updated_at = now() WHERE id = o.id;
  UPDATE public.vault_cards v SET reserved_offer_id = NULL WHERE v.reserved_offer_id = o.id;
  GET DIAGNOSTICS n = ROW_COUNT;
  DELETE FROM public.orders x WHERE x.vault_offer_id = o.id AND x.payment_status = 'awaiting_payment';
  PERFORM public.vault_offer_notify(o.buyer_id, CASE _reason WHEN 'expired' THEN 'Your accepted Vault offer expired because it was not paid in time. You were not charged.' ELSE 'Your accepted Vault offer was cancelled. You were not charged.' END, '/orders');
  PERFORM public.vault_offer_notify(o.owner_id, CASE _reason WHEN 'expired' THEN 'The buyer did not pay an accepted Vault offer in time. The items are no longer held.' ELSE 'An accepted Vault offer was cancelled before payment. The items are no longer held.' END, '/vault');
  RETURN jsonb_build_object('ok', true, 'released', n);
END $$;
REVOKE ALL ON FUNCTION public.release_vault_offer(uuid, text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_vault_offer(uuid, text, uuid, text) TO service_role;

-- The order for a Vault offer: who may create it, and that it says exactly what was agreed.
CREATE FUNCTION public.vault_offer_order_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE o public.vault_offers;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.vault_offer_id IS DISTINCT FROM OLD.vault_offer_id THEN RAISE EXCEPTION 'an order cannot be attached to or moved between Vault offers' USING ERRCODE = '42501'; END IF;
    IF NEW.vault_offer_id IS NULL THEN RETURN NEW; END IF;
    IF NEW.buyer_id <> OLD.buyer_id OR NEW.seller_id <> OLD.seller_id
       OR round((NEW.amount - coalesce(NEW.shipping_amount, 0)) * 100) <> round((OLD.amount - coalesce(OLD.shipping_amount, 0)) * 100) THEN
      RAISE EXCEPTION 'the agreed Vault offer amount and parties cannot be changed on its order' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.vault_offer_id IS NULL THEN RETURN NEW; END IF;
  IF session_user IN ('anon', 'authenticated') OR current_setting('request.jwt.claims', true)::jsonb->>'role' IN ('anon', 'authenticated') THEN
    RAISE EXCEPTION 'Vault offer orders are created by PullBid Live' USING ERRCODE = '42501';
  END IF;
  IF NEW.listing_id IS NOT NULL OR NEW.stream_id IS NOT NULL OR NEW.payment_status <> 'awaiting_payment' THEN RAISE EXCEPTION 'a Vault offer order starts unpaid and belongs to no listing or show'; END IF;
  PERFORM 1 FROM public.vault_cards v WHERE v.id IN (SELECT i.card_id FROM public.vault_offer_items i WHERE i.offer_id = NEW.vault_offer_id) ORDER BY v.id FOR UPDATE;
  SELECT * INTO o FROM public.vault_offers WHERE id = NEW.vault_offer_id FOR UPDATE;
  IF NOT FOUND OR o.status <> 'accepted' OR o.paid_at IS NOT NULL THEN RAISE EXCEPTION 'this Vault offer is not waiting for payment'; END IF;
  IF o.payment_due_at <= now() THEN RAISE EXCEPTION 'the payment window for this Vault offer has ended'; END IF;
  IF NEW.buyer_id <> o.buyer_id OR NEW.seller_id <> o.owner_id THEN RAISE EXCEPTION 'the order does not match the people in the Vault offer'; END IF;
  IF round((NEW.amount - coalesce(NEW.shipping_amount, 0)) * 100) <> o.amount_cents THEN RAISE EXCEPTION 'the order must charge exactly the agreed Vault offer amount'; END IF;
  IF EXISTS (SELECT 1 FROM public.vault_offer_items i LEFT JOIN public.vault_cards v ON v.id = i.card_id
              WHERE i.offer_id = o.id AND (v.id IS NULL OR v.reserved_offer_id IS DISTINCT FROM o.id OR coalesce(v.is_sold, false) OR v.user_id <> o.owner_id)) THEN
    RAISE EXCEPTION 'an item in this Vault offer is no longer held for it';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER a_vault_offer_order_guard BEFORE INSERT OR UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.vault_offer_order_guard();

-- Payment confirmed (the existing signed payment notice marks the order paid): every item becomes sold together,
-- in the same step as the order. Order failed, cancelled or removed while unpaid: the items are given back.
CREATE FUNCTION public.vault_offer_order_outcome() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE o public.vault_offers; ord record;
BEGIN
  IF TG_OP = 'DELETE' THEN ord := OLD; ELSE ord := NEW; END IF;
  IF ord.vault_offer_id IS NULL THEN RETURN NULL; END IF;
  PERFORM 1 FROM public.vault_cards v WHERE v.id IN (SELECT i.card_id FROM public.vault_offer_items i WHERE i.offer_id = ord.vault_offer_id) ORDER BY v.id FOR UPDATE;
  SELECT * INTO o FROM public.vault_offers WHERE id = ord.vault_offer_id FOR UPDATE;
  IF TG_OP = 'UPDATE' AND NEW.payment_status = 'paid' AND OLD.payment_status IS DISTINCT FROM 'paid' THEN
    IF o.paid_at IS NOT NULL THEN RETURN NULL; END IF;                         -- a repeated notice changes nothing
    IF o.status <> 'accepted' OR EXISTS (SELECT 1 FROM public.vault_offer_items i JOIN public.vault_cards v ON v.id = i.card_id
          WHERE i.offer_id = o.id AND (v.reserved_offer_id IS DISTINCT FROM o.id OR coalesce(v.is_sold, false))) THEN
      -- The hold ended before this payment arrived. The payment is not refused and nothing is sold: it is
      -- recorded for refund recovery (08b) so the buyer is never left charged without a documented resolution.
      PERFORM public.record_payment_recovery('unknown', coalesce(NEW.stripe_payment_intent_id, 'order:' || NEW.id::text), 'hold_lost', NEW.buyer_id,
        round(NEW.amount * 100)::bigint, NEW.seller_id, NEW.id, NULL, o.id, NULL, jsonb_build_object('offer_status', o.status));
      RETURN NULL;
    END IF;
    UPDATE public.vault_cards v SET is_sold = true, status = 'sold', sold_at = now(), accept_offers = false WHERE v.reserved_offer_id = o.id;
    UPDATE public.vault_offers SET paid_at = now(), updated_at = now() WHERE id = o.id;
    PERFORM public.vault_offer_notify(o.owner_id, 'Payment received for your accepted Vault offer. Please ship the items.', '/store');
  ELSIF o.status = 'accepted' AND o.paid_at IS NULL AND (TG_OP = 'DELETE' OR NEW.payment_status IN ('cancelled', 'refunded') OR NEW.status = 'cancelled') THEN
    UPDATE public.vault_offers SET status = 'cancelled', updated_at = now() WHERE id = o.id;
    UPDATE public.vault_cards v SET reserved_offer_id = NULL WHERE v.reserved_offer_id = o.id;
    PERFORM public.vault_offer_notify(o.buyer_id, 'Your accepted Vault offer was cancelled. You were not charged.', '/orders');
    PERFORM public.vault_offer_notify(o.owner_id, 'An accepted Vault offer was cancelled before payment. The items are no longer held.', '/vault');
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER zz_vault_offer_order_outcome AFTER UPDATE OF payment_status, status OR DELETE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.vault_offer_order_outcome();
REVOKE ALL ON FUNCTION public.vault_offer_order_guard(), public.vault_offer_order_outcome() FROM PUBLIC, anon, authenticated;

-- Timed housekeeping, server only. Releases every accepted offer whose payment window ended without a payment in
-- progress, closes unanswered offers past their deadline, and reports the ones it left alone because a payment
-- had started (the server confirms those with the payment provider before releasing them).
CREATE FUNCTION public.expire_unpaid_vault_offers(_limit integer DEFAULT 50) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r record; res jsonb; released integer := 0; waiting uuid[] := '{}'; closed integer;
BEGIN
  FOR r IN SELECT id FROM public.vault_offers WHERE status = 'accepted' AND paid_at IS NULL AND payment_due_at <= now() ORDER BY payment_due_at LIMIT least(greatest(coalesce(_limit, 50), 1), 200) LOOP
    res := public.release_vault_offer(r.id, 'expired');
    IF (res->>'ok')::boolean THEN released := released + 1; ELSIF res->>'reason' = 'payment_started' THEN waiting := waiting || r.id; END IF;
  END LOOP;
  UPDATE public.vault_offers SET status = 'expired', updated_at = now() WHERE status IN ('pending', 'countered') AND expires_at <= now();
  GET DIAGNOSTICS closed = ROW_COUNT;
  RETURN jsonb_build_object('released', released, 'payment_in_progress', to_jsonb(waiting), 'unanswered_closed', closed);
END $$;
REVOKE ALL ON FUNCTION public.expire_unpaid_vault_offers(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_unpaid_vault_offers(integer) TO service_role;

-- A held item cannot be sold, listed, traded, queued for a show, given away or removed by any other route.
CREATE FUNCTION public.vault_held_item_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE cid uuid; held uuid;
BEGIN
  IF TG_TABLE_NAME = 'vault_cards' THEN
    IF OLD.reserved_offer_id IS NULL THEN RETURN coalesce(NEW, OLD); END IF;
    IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'This item is held for an accepted offer and cannot be removed.' USING ERRCODE = 'P0001'; END IF;
    IF NEW.user_id IS DISTINCT FROM OLD.user_id OR (NEW.listed_listing_id IS NOT NULL AND OLD.listed_listing_id IS NULL)
       OR (NEW.reserved_offer_id = OLD.reserved_offer_id AND coalesce(NEW.is_sold, false) AND NOT coalesce(OLD.is_sold, false)
           AND NOT EXISTS (SELECT 1 FROM public.orders x WHERE x.vault_offer_id = OLD.reserved_offer_id AND x.payment_status = 'paid')) THEN
      RAISE EXCEPTION 'This item is held for an accepted offer.' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;
  cid := NEW.vault_card_id;
  IF cid IS NULL OR (TG_OP = 'UPDATE' AND NEW.vault_card_id IS NOT DISTINCT FROM OLD.vault_card_id) THEN RETURN NEW; END IF;
  SELECT v.reserved_offer_id INTO held FROM public.vault_cards v WHERE v.id = cid FOR UPDATE;
  IF held IS NOT NULL THEN RAISE EXCEPTION 'This item is held for an accepted offer, so it cannot be listed, traded or queued right now.' USING ERRCODE = 'P0001'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.vault_held_item_guard() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER a_vault_held_item_guard BEFORE UPDATE OR DELETE ON public.vault_cards FOR EACH ROW EXECUTE FUNCTION public.vault_held_item_guard();
CREATE TRIGGER a_vault_held_item_guard BEFORE INSERT OR UPDATE ON public.listings FOR EACH ROW EXECUTE FUNCTION public.vault_held_item_guard();
CREATE TRIGGER a_vault_held_item_guard BEFORE INSERT OR UPDATE ON public.auction_queue FOR EACH ROW EXECUTE FUNCTION public.vault_held_item_guard();
CREATE TRIGGER a_vault_held_item_guard BEFORE INSERT ON public.trade_card_locks FOR EACH ROW EXECUTE FUNCTION public.vault_held_item_guard();
