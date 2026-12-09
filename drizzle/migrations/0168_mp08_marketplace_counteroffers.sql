-- REVIEW CANDIDATE ONLY. Counteroffers on Marketplace listing offers (item 14).
-- Existing offer deadline (read Dec 8 2026): the buyer picks 1, 2, 6, 12 or 24 hours when sending an offer; there
-- is no fixed deadline. No new deadline is introduced: a counteroffer restarts the SAME length the buyer chose.
-- Owner workflow (Dec 8 2026): when the buyer accepts a seller's counteroffer the database checks the item is
-- still available, holds it for that buyer and starts the existing 30-minute payment window, all in one step.
-- The seller never has to accept their own counteroffer again.
ALTER TABLE public.offers ADD COLUMN counter_amount numeric CHECK (counter_amount IS NULL OR counter_amount > 0);
ALTER TABLE public.offers ADD COLUMN buyer_agreed_at timestamptz;
ALTER TABLE public.offers DROP CONSTRAINT IF EXISTS offers_status_check_v2;
ALTER TABLE public.offers DROP CONSTRAINT IF EXISTS offers_status_check;
ALTER TABLE public.offers ADD CONSTRAINT offers_status_check_v3 CHECK (status = ANY (ARRAY['pending', 'accepted', 'rejected', 'cancelled', 'expired', 'countered']));

-- Today the row rule "Sellers update offers" lets a seller's browser rewrite any part of an offer, including the
-- amount of an accepted one. From here a browser may only decline (pending or countered -> rejected); amounts,
-- counters, deadlines and every other outcome change only inside the reviewed functions.
-- Same guard as release-candidates/offer-security-patch/01 (which may already be applied on its own), widened only
-- so that a pending OR countered offer can be declined.
CREATE OR REPLACE FUNCTION public.offers_browser_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE _seller uuid; _secs numeric; _h int;
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status IS DISTINCT FROM 'pending' THEN RAISE EXCEPTION 'A new offer always starts as pending' USING ERRCODE = '42501'; END IF;
    SELECT l.seller_id INTO _seller FROM public.listings l WHERE l.id = NEW.listing_id;
    IF _seller IS NULL OR NEW.seller_id IS DISTINCT FROM _seller THEN RAISE EXCEPTION 'An offer must be addressed to the seller of that listing' USING ERRCODE = '42501'; END IF;
    IF NEW.buyer_id = _seller THEN RAISE EXCEPTION 'You cannot make an offer on your own listing' USING ERRCODE = '42501'; END IF;
    NEW.created_at := now();
    _secs := extract(epoch FROM (NEW.expires_at - now()));   -- exactly the five lengths buyers choose today
    IF _secs IS NULL OR _secs <= 0 OR _secs > 24 * 3600 + 1800 THEN
      RAISE EXCEPTION 'An offer must expire in 1, 2, 6, 12 or 24 hours' USING ERRCODE = '42501';
    END IF;
    SELECT h INTO _h FROM unnest(ARRAY[1, 2, 6, 12, 24]) AS h ORDER BY abs(_secs - h * 3600), h LIMIT 1;
    NEW.expires_at := now() + make_interval(hours => _h);
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW) - 'status') IS DISTINCT FROM (to_jsonb(OLD) - 'status')
     OR NOT (NEW.status = OLD.status OR (OLD.status IN ('pending', 'countered') AND NEW.status = 'rejected')) THEN
    RAISE EXCEPTION 'Offers can only be declined here; amounts and outcomes are set by PullBid Live' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS a_offers_browser_guard ON public.offers;
CREATE TRIGGER a_offers_browser_guard BEFORE INSERT OR UPDATE ON public.offers FOR EACH ROW EXECUTE FUNCTION public.offers_browser_guard();

CREATE FUNCTION public.seller_counter_listing_offer(_offer_id uuid, _amount numeric) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE me uuid := auth.uid(); o public.offers; l record; win interval;
BEGIN
  IF me IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'sign_in'); END IF;
  -- Listing first, then the offer: the same order as accepting, buying and releasing, so they queue.
  SELECT x.id, x.closed_at, x.accepts_offers, x.channel INTO l FROM public.listings x WHERE x.id = (SELECT listing_id FROM public.offers WHERE id = _offer_id) FOR UPDATE;
  SELECT * INTO o FROM public.offers WHERE id = _offer_id FOR UPDATE;
  IF NOT FOUND OR o.seller_id <> me THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
  IF o.status <> 'pending' THEN RETURN jsonb_build_object('ok', false, 'reason', 'closed'); END IF;
  IF o.expires_at <= now() THEN RETURN jsonb_build_object('ok', false, 'reason', 'expired'); END IF;
  IF l.closed_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'listing_closed'); END IF;
  IF public.listing_units_free(o.listing_id) < 1 THEN RETURN jsonb_build_object('ok', false, 'reason', 'being_purchased'); END IF;
  IF _amount IS NULL OR round(_amount, 2) <= o.amount OR _amount > 1000000 THEN RETURN jsonb_build_object('ok', false, 'reason', 'counter_must_be_higher'); END IF;
  win := least(greatest(o.expires_at - o.created_at, interval '1 hour'), interval '24 hours');   -- the length the buyer chose
  UPDATE public.offers SET status = 'countered', counter_amount = round(_amount, 2), buyer_agreed_at = NULL, expires_at = now() + win WHERE id = o.id;
  BEGIN PERFORM public.notify_user(_user_id => o.buyer_id, _type => 'offer', _category => 'bids', _body => 'The seller sent a counteroffer of $' || to_char(round(_amount, 2), 'FM999999990.00') || '. It expires in ' || CASE WHEN win >= interval '2 hours' THEN round(extract(epoch FROM win) / 3600)::text || ' hours' WHEN win >= interval '1 hour' THEN '1 hour' ELSE round(extract(epoch FROM win) / 60)::text || ' minutes' END || '. Accepting it holds the item for you and starts your payment window.', _link => '/market/' || o.listing_id::text);
  EXCEPTION WHEN OTHERS THEN NULL; END;
  RETURN jsonb_build_object('ok', true, 'status', 'countered', 'expires_at', now() + win);
END $$;

-- _expected_amount is the counter the buyer was looking at; a different stored amount is refused, never charged.
CREATE FUNCTION public.buyer_answer_listing_counter(_offer_id uuid, _agree boolean, _expected_amount numeric DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE me uuid := auth.uid(); o public.offers; l public.listings;
BEGIN
  IF me IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'sign_in'); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.offers x WHERE x.id = _offer_id AND x.buyer_id = me) THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
  SELECT * INTO l FROM public.listings WHERE id = (SELECT listing_id FROM public.offers WHERE id = _offer_id) FOR UPDATE;
  SELECT * INTO o FROM public.offers WHERE id = _offer_id FOR UPDATE;
  IF o.status <> 'countered' OR o.counter_amount IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'closed'); END IF;
  IF o.expires_at <= now() THEN
    UPDATE public.offers SET status = 'expired' WHERE id = o.id;
    RETURN jsonb_build_object('ok', false, 'reason', 'expired');
  END IF;
  IF NOT _agree THEN
    UPDATE public.offers SET status = 'rejected' WHERE id = o.id;
    BEGIN PERFORM public.notify_user(_user_id => o.seller_id, _type => 'offer', _category => 'bids', _body => 'The buyer declined your counteroffer.', _link => '/store');
    EXCEPTION WHEN OTHERS THEN NULL; END;
    RETURN jsonb_build_object('ok', true, 'status', 'rejected');
  END IF;
  IF _expected_amount IS NULL OR round(_expected_amount, 2) <> o.counter_amount THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'amount_changed', 'counter_amount', o.counter_amount);
  END IF;
  IF l.id IS NULL OR l.closed_at IS NOT NULL OR l.channel <> 'marketplace' THEN RETURN jsonb_build_object('ok', false, 'reason', 'listing_closed'); END IF;
  IF public.listing_units_free(l.id) < 1 THEN RETURN jsonb_build_object('ok', false, 'reason', 'being_purchased'); END IF;
  IF public.is_user_suspended(o.seller_id) OR public.is_user_suspended(me) THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_allowed'); END IF;
  -- Hold: the same three markers and auction change that accepting an offer writes, so payment, the buyer's
  -- cancellation and the 30-minute release treat it exactly like any accepted offer.
  UPDATE public.offers SET status = 'accepted', amount = o.counter_amount, counter_amount = NULL, buyer_agreed_at = now() WHERE id = o.id;
  UPDATE public.listings SET closed_at = now(), closed_by = 'offer', closed_winner_id = o.buyer_id,
    auction_status = CASE WHEN is_auction AND auction_status = 'active' THEN 'sold_early' ELSE auction_status END
   WHERE id = l.id;
  BEGIN PERFORM public.notify_user(_user_id => o.seller_id, _type => 'offer', _category => 'bids', _body => format('The buyer accepted your counteroffer of $%s on "%s". The item is held for them while they pay.', to_char(o.counter_amount, 'FM999999990.00'), left(l.title, 80)), _link => '/store');
  EXCEPTION WHEN OTHERS THEN NULL; END;
  RETURN jsonb_build_object('ok', true, 'status', 'accepted', 'amount', o.counter_amount, 'pay_by', now() + interval '30 minutes');
END $$;
REVOKE ALL ON FUNCTION public.offers_browser_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.seller_counter_listing_offer(uuid, numeric) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.buyer_answer_listing_counter(uuid, boolean, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.seller_counter_listing_offer(uuid, numeric) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.buyer_answer_listing_counter(uuid, boolean, numeric) TO authenticated, service_role;
