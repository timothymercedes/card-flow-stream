-- Undo: puts the two replaced steps back exactly as they were and removes the added step. No record is removed;
-- offers keep whatever deadline they already have.
DROP FUNCTION IF EXISTS public.expire_listing_negotiations();
CREATE OR REPLACE FUNCTION public.seller_counter_listing_offer(_offer_id uuid, _amount numeric) RETURNS jsonb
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
  win := public.listing_offer_window(o.id);   -- the length the buyer chose, unchanged however many counters came before
  UPDATE public.offers SET status = 'countered', counter_amount = round(_amount, 2), buyer_agreed_at = NULL, expires_at = now() + win WHERE id = o.id;
  BEGIN PERFORM public.notify_user(_user_id => o.buyer_id, _type => 'offer', _category => 'bids', _body => 'The seller sent a counteroffer of $' || to_char(round(_amount, 2), 'FM999999990.00') || '. It expires in ' || CASE WHEN win >= interval '2 hours' THEN round(extract(epoch FROM win) / 3600)::text || ' hours' WHEN win >= interval '1 hour' THEN '1 hour' ELSE round(extract(epoch FROM win) / 60)::text || ' minutes' END || '. Accepting it holds the item for you and starts your payment window.', _link => '/market/' || o.listing_id::text);
  EXCEPTION WHEN OTHERS THEN NULL; END;
  RETURN jsonb_build_object('ok', true, 'status', 'countered', 'expires_at', now() + win);
END $$;

CREATE OR REPLACE FUNCTION public.buyer_counter_listing_offer(_offer_id uuid, _amount numeric) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE me uuid := auth.uid(); o public.offers; l record; win interval; amt numeric;
BEGIN
  IF me IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'sign_in'); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.offers x WHERE x.id = _offer_id AND x.buyer_id = me) THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
  -- Listing first, then the offer: the same order as accepting, buying and releasing, so they queue.
  SELECT x.id, x.closed_at, x.title, x.seller_id INTO l FROM public.listings x WHERE x.id = (SELECT listing_id FROM public.offers WHERE id = _offer_id) FOR UPDATE;
  SELECT * INTO o FROM public.offers WHERE id = _offer_id FOR UPDATE;
  IF o.status <> 'countered' OR o.counter_amount IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'closed'); END IF;
  IF o.expires_at <= now() THEN
    UPDATE public.offers SET status = 'expired' WHERE id = o.id;
    RETURN jsonb_build_object('ok', false, 'reason', 'expired');
  END IF;
  IF l.closed_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'listing_closed'); END IF;
  IF public.listing_has_live_bid(o.listing_id) THEN RETURN jsonb_build_object('ok', false, 'reason', 'bidding_started'); END IF;
  IF public.listing_units_free(o.listing_id) < 1 THEN RETURN jsonb_build_object('ok', false, 'reason', 'being_purchased'); END IF;
  amt := round(_amount, 2);
  -- A counter must move toward agreement: above the buyer's own last offer, below the seller's price.
  IF amt IS NULL OR amt <= o.amount OR amt >= o.counter_amount THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'counter_out_of_range', 'amount', o.amount, 'counter_amount', o.counter_amount);
  END IF;
  win := public.listing_offer_window(o.id);
  -- The buyer's new price supersedes both earlier prices; it is the seller's turn again and nothing is held.
  UPDATE public.offers SET status = 'pending', amount = amt, counter_amount = NULL, buyer_agreed_at = NULL, expires_at = now() + win WHERE id = o.id;
  BEGIN PERFORM public.notify_user(_user_id => o.seller_id, _type => 'offer', _category => 'bids',
    _body => format('The buyer answered your counteroffer on "%s" with a new offer of $%s. It expires in %s.', left(l.title, 80), to_char(amt, 'FM999999990.00'),
                    CASE WHEN win >= interval '2 hours' THEN round(extract(epoch FROM win) / 3600)::text || ' hours' ELSE '1 hour' END),
    _link => '/store');
  EXCEPTION WHEN OTHERS THEN NULL; END;
  RETURN jsonb_build_object('ok', true, 'status', 'pending', 'amount', amt, 'expires_at', now() + win);
END $$;
