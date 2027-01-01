-- Operational repairs, Jan 1 2027. Three parts for the app's database; each is additive or replaces one function.
-- No order, payment, fee, payout or address record is rewritten. Undo with rollback.sql (keeps every record).
-- The isolated-only withdrawal test step is NOT part of this file and is never applied to the app.

-- ── Part 1. Timed release of an accepted offer when the buyer bought another unit earlier ──────────────────────
-- Same rule the app already uses (offerOrdersSince): only orders made since the offer was sent belong to it.
CREATE OR REPLACE FUNCTION public.release_accepted_offer(_offer_id uuid, _buyer_id uuid, _reason text, _expected_intent text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE _o public.offers%ROWTYPE; _l public.listings%ROWTYPE; _ord record; _removed int := 0;
BEGIN
  IF _reason NOT IN ('buyer_cancelled','expired') THEN RAISE EXCEPTION 'Unknown release reason'; END IF;
  IF _reason = 'buyer_cancelled' AND _buyer_id IS NULL THEN RAISE EXCEPTION 'A buyer is required to cancel'; END IF;
  SELECT * INTO _o FROM public.offers WHERE id = _offer_id;
  IF _o.id IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
  IF _buyer_id IS NOT NULL AND _o.buyer_id <> _buyer_id THEN RAISE EXCEPTION 'Only the buyer can cancel this offer' USING ERRCODE = '42501'; END IF;
  -- Same lock order as accepting an offer and as payment settlement (listing first), so they queue instead of colliding.
  SELECT * INTO _l FROM public.listings WHERE id = _o.listing_id FOR UPDATE;
  SELECT * INTO _o FROM public.offers WHERE id = _offer_id FOR UPDATE;
  IF _o.status <> 'accepted' THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_accepted'); END IF;
  IF _l.closed_at IS NULL OR _l.closed_by IS DISTINCT FROM 'offer' OR _l.closed_winner_id IS DISTINCT FROM _o.buyer_id THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_reserved');
  END IF;
  -- The timed release is refused inside the database too until the full 3 hours have passed since the offer was accepted.
  IF _reason = 'expired' AND _l.closed_at > now() - interval '3 hours' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_due');
  END IF;
  -- Every order this buyer made for the listing since the offer was sent is locked and inspected before anything
  -- changes. An earlier purchase of another unit is a separate sale: it neither blocks the release nor is touched.
  FOR _ord IN SELECT id, payment_status, stripe_payment_intent_id FROM public.orders
               WHERE listing_id = _l.id AND buyer_id = _o.buyer_id AND created_at >= _o.created_at FOR UPDATE LOOP
    IF _ord.payment_status <> 'awaiting_payment' THEN RETURN jsonb_build_object('ok', false, 'reason', 'already_paid'); END IF;
    IF _ord.stripe_payment_intent_id IS DISTINCT FROM _expected_intent THEN RETURN jsonb_build_object('ok', false, 'reason', 'payment_started'); END IF;
  END LOOP;
  DELETE FROM public.orders WHERE listing_id = _l.id AND buyer_id = _o.buyer_id AND payment_status = 'awaiting_payment' AND created_at >= _o.created_at;
  GET DIAGNOSTICS _removed = ROW_COUNT;
  UPDATE public.offers SET status = CASE WHEN _reason = 'expired' THEN 'expired' ELSE 'cancelled' END WHERE id = _o.id;
  -- Only the three "closed" markers change; price, description, photos and every other listing detail are untouched.
  UPDATE public.listings SET closed_at = NULL, closed_by = NULL, closed_winner_id = NULL,
    auction_status = CASE WHEN is_auction AND auction_status = 'sold_early'
                          THEN CASE WHEN auction_ends_at IS NULL OR auction_ends_at > now() THEN 'active' ELSE 'ended' END
                          ELSE auction_status END
   WHERE id = _l.id;
  BEGIN -- alerts can never undo the release
    PERFORM public.notify_user(_user_id => _o.buyer_id, _type => 'offer', _category => 'marketplace',
      _body => format(CASE WHEN _reason = 'expired' THEN 'Your accepted offer on "%s" expired because it was not paid in time. You were not charged.'
                           ELSE 'You cancelled your accepted offer on "%s". You were not charged.' END, _l.title),
      _link => '/market/' || _l.id::text);
    PERFORM public.notify_user(_user_id => _l.seller_id, _type => 'offer', _category => 'marketplace',
      _body => format(CASE WHEN _reason = 'expired' THEN 'The buyer did not pay the accepted offer on "%s" in time. Your listing is back on the Marketplace at its original price.'
                           ELSE 'The buyer cancelled their accepted offer on "%s". Your listing is back on the Marketplace at its original price.' END, _l.title),
      _link => '/market/' || _l.id::text);
  EXCEPTION WHEN OTHERS THEN NULL; END;
  RETURN jsonb_build_object('ok', true, 'listing_id', _l.id, 'orders_removed', _removed);
END $function$
;

-- ── Part 2. The selling fee rate kept on a new order is the seller's recorded rate, not a fixed 5% ─────────────
-- New orders only. The fee actually charged is still decided and recorded at payment by the existing steps; this
-- only stops an unpaid order from carrying a 5% figure that belongs to no rule. Existing orders are not touched.
ALTER TABLE public.orders ALTER COLUMN commission_rate SET DEFAULT 0.08;
COMMENT ON COLUMN public.orders.commission_rate IS 'Selling fee rate. Stamped from the seller''s recorded rate when the order is created; replaced by the charged rate at payment. Orders created before Jan 1 2027 without commission_amount may still carry the old 0.05 default.';

CREATE OR REPLACE FUNCTION public.orders_stamp_selling_rate() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $fn$
DECLARE _standard integer; _tier integer; _custom integer; _bps integer;
BEGIN
  -- A fee that was already charged, and company retail (no seller side), are left exactly as written.
  IF NEW.commission_amount IS NOT NULL OR COALESCE(NEW.company_retail, false) THEN RETURN NEW; END IF;
  BEGIN
    _standard := (public.seller_tier_for(0)).tier_rate_bps;
    SELECT s.rate_bps INTO _tier FROM public.seller_tier_status s WHERE s.seller_id = NEW.seller_id;
    SELECT min(c.rate_bps) INTO _custom FROM public.seller_custom_rates c
     WHERE c.seller_id = NEW.seller_id AND c.revoked_at IS NULL AND c.starts_at <= now() AND (c.ends_at IS NULL OR c.ends_at > now());
    _bps := COALESCE(_tier, _standard);
    IF _custom IS NOT NULL AND _custom < _bps THEN _bps := _custom; END IF;
    IF _bps IS NOT NULL AND _bps >= 0 AND _bps <= _standard THEN NEW.commission_rate := _bps / 10000.0; END IF;
  EXCEPTION WHEN OTHERS THEN NULL; -- a fault here must never stop an order: the column default (Standard) stays
  END;
  RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.orders_stamp_selling_rate() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS a1_orders_stamp_selling_rate ON public.orders;
CREATE TRIGGER a1_orders_stamp_selling_rate BEFORE INSERT ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.orders_stamp_selling_rate();

-- ── Part 3. One counter for the delivery address, so a postage purchase can be tied to the address it was priced for ─
-- The counter goes up by one whenever any delivery address field changes, whoever changes it. Nobody can set it by
-- hand. Buying postage claims the order only while the counter still equals the one read with the address.
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS ship_address_revision integer NOT NULL DEFAULT 0;
COMMENT ON COLUMN public.orders.ship_address_revision IS 'Counts changes to the delivery address. Maintained by trigger only; server-side use.';

CREATE OR REPLACE FUNCTION public.orders_address_revision() RETURNS trigger
LANGUAGE plpgsql SET search_path TO '' AS $fn$
BEGIN
  IF (NEW.ship_name, NEW.ship_address, NEW.ship_city, NEW.ship_state, NEW.ship_zip, NEW.ship_country)
     IS DISTINCT FROM (OLD.ship_name, OLD.ship_address, OLD.ship_city, OLD.ship_state, OLD.ship_zip, OLD.ship_country) THEN
    NEW.ship_address_revision := OLD.ship_address_revision + 1;
  ELSE
    NEW.ship_address_revision := OLD.ship_address_revision;
  END IF;
  RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.orders_address_revision() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS zzzzzzzz_orders_address_revision ON public.orders;
CREATE TRIGGER zzzzzzzz_orders_address_revision BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.orders_address_revision();
