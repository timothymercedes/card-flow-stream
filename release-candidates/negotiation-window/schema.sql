-- REVIEW CANDIDATE. Marketplace negotiation window (owner rules Dec 9 2026):
--   * the seller's FIRST counteroffer starts one 30-minute window for the whole negotiation;
--   * later counteroffers from either side never restart, extend or reset it;
--   * after that first counter the buyer may answer with a new price at most three times (the buyer's original
--     offer is not one of the three); after that the buyer can only accept or decline the seller's latest price;
--   * when the window runs out the offer expires, both sides are told, nothing is held and nothing is sold.
-- No table, column, policy or grant on existing objects changes: the start of the window and the number of buyer
-- counters are read from the permanent offer_history, which browsers cannot write. Two live steps are replaced
-- with the same text plus these rules, and one service-only step is added.

CREATE OR REPLACE FUNCTION public.seller_counter_listing_offer(_offer_id uuid, _amount numeric) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE me uuid := auth.uid(); o public.offers; l record; started timestamptz; deadline timestamptz; used integer; mins integer;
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
  -- The first counter starts the single 30-minute window; every later counter keeps the deadline already set.
  started := (SELECT min(h.created_at) FROM public.offer_history h WHERE h.offer_kind = 'listing' AND h.offer_id = o.id AND h.event = 'seller_countered');
  deadline := CASE WHEN started IS NULL THEN now() + interval '30 minutes' ELSE o.expires_at END;
  used := (SELECT count(*) FROM public.offer_history h WHERE h.offer_kind = 'listing' AND h.offer_id = o.id AND h.event = 'buyer_countered');
  mins := greatest(1, ceil(extract(epoch FROM (deadline - now())) / 60)::integer);
  UPDATE public.offers SET status = 'countered', counter_amount = round(_amount, 2), buyer_agreed_at = NULL, expires_at = deadline WHERE id = o.id;
  BEGIN PERFORM public.notify_user(_user_id => o.buyer_id, _type => 'offer', _category => 'bids', _body => 'The seller sent a counteroffer of $' || to_char(round(_amount, 2), 'FM999999990.00') || '. You have ' || mins || CASE WHEN mins = 1 THEN ' minute' ELSE ' minutes' END || ' left to agree. Accepting it holds the item for you and starts your payment window.', _link => '/market/' || o.listing_id::text);
  EXCEPTION WHEN OTHERS THEN NULL; END;
  RETURN jsonb_build_object('ok', true, 'status', 'countered', 'expires_at', deadline, 'counters_left', greatest(0, 3 - used));
END $$;

CREATE OR REPLACE FUNCTION public.buyer_counter_listing_offer(_offer_id uuid, _amount numeric) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE me uuid := auth.uid(); o public.offers; l record; amt numeric; used integer; mins integer;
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
  -- Three buyer counteroffers per negotiation, counted from the permanent history. The original offer is not one of them.
  used := (SELECT count(*) FROM public.offer_history h WHERE h.offer_kind = 'listing' AND h.offer_id = o.id AND h.event = 'buyer_countered');
  IF used >= 3 THEN RETURN jsonb_build_object('ok', false, 'reason', 'no_counters_left', 'counter_amount', o.counter_amount); END IF;
  amt := round(_amount, 2);
  -- A counter must move toward agreement: above the buyer's own last offer, below the seller's price.
  IF amt IS NULL OR amt <= o.amount OR amt >= o.counter_amount THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'counter_out_of_range', 'amount', o.amount, 'counter_amount', o.counter_amount);
  END IF;
  mins := greatest(1, ceil(extract(epoch FROM (o.expires_at - now())) / 60)::integer);
  -- The buyer's new price supersedes both earlier prices; it is the seller's turn again and nothing is held.
  -- The deadline is left exactly as the first counteroffer set it.
  UPDATE public.offers SET status = 'pending', amount = amt, counter_amount = NULL, buyer_agreed_at = NULL WHERE id = o.id;
  BEGIN PERFORM public.notify_user(_user_id => o.seller_id, _type => 'offer', _category => 'bids',
    _body => format('The buyer answered your counteroffer on "%s" with a new offer of $%s. %s left to agree.', left(l.title, 80), to_char(amt, 'FM999999990.00'),
                    mins || CASE WHEN mins = 1 THEN ' minute' ELSE ' minutes' END),
    _link => '/store');
  EXCEPTION WHEN OTHERS THEN NULL; END;
  RETURN jsonb_build_object('ok', true, 'status', 'pending', 'amount', amt, 'expires_at', o.expires_at, 'counters_left', 2 - used);
END $$;

-- Run by the scheduled job only: negotiations whose window ran out expire and both sides are told.
-- Nothing is held during a negotiation, so nothing is released, sold or transferred here, and offers that were
-- never countered (still inside the buyer's own 1 to 24 hours) are not touched.
CREATE FUNCTION public.expire_listing_negotiations() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r record; o public.offers; n integer := 0; t text;
BEGIN
  FOR r IN SELECT x.id, x.listing_id FROM public.offers x
            WHERE x.status IN ('pending', 'countered') AND x.expires_at <= now()
              AND EXISTS (SELECT 1 FROM public.offer_history h WHERE h.offer_kind = 'listing' AND h.offer_id = x.id AND h.event = 'seller_countered')
            ORDER BY x.listing_id, x.id LIMIT 200 LOOP
    SELECT left(x.title, 80) INTO t FROM public.listings x WHERE x.id = r.listing_id FOR UPDATE;   -- listing first, then the offer
    SELECT * INTO o FROM public.offers WHERE id = r.id FOR UPDATE;
    IF o.status NOT IN ('pending', 'countered') OR o.expires_at > now() THEN CONTINUE; END IF;
    UPDATE public.offers SET status = 'expired' WHERE id = o.id;
    n := n + 1;
    BEGIN
      PERFORM public.notify_user(_user_id => o.buyer_id, _type => 'offer', _category => 'bids', _body => format('Your negotiation on "%s" ran out of time before a price was agreed. Nothing was charged and the item was not sold.', coalesce(t, 'this item')), _link => '/market/' || o.listing_id::text);
      PERFORM public.notify_user(_user_id => o.seller_id, _type => 'offer', _category => 'bids', _body => format('The negotiation on "%s" ran out of time before a price was agreed. Your item is still for sale.', coalesce(t, 'your item')), _link => '/store');
    EXCEPTION WHEN OTHERS THEN NULL; END;
  END LOOP;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.expire_listing_negotiations() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_listing_negotiations() TO service_role;
