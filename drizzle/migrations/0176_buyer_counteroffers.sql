-- REVIEW CANDIDATE. Marketplace offers: the buyer may answer a seller's counteroffer with a new price, so both
-- sides can keep negotiating until one accepts, declines, withdraws or the offer runs out.
-- Nothing is held and nothing is charged by a counter; acceptance still goes through the existing reviewed steps.
-- No table, column, policy or grant on existing objects changes. Two live steps are replaced with the same text
-- plus one line each (the response window, and the history name for the buyer's counter).

-- The response length the buyer chose (1, 2, 6, 12 or 24 hours), read from the last recorded step so it never
-- grows when the two sides counter several times.
CREATE FUNCTION public.listing_offer_window(_offer_id uuid) RETURNS interval
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT make_interval(hours => (SELECT h FROM unnest(ARRAY[1, 2, 6, 12, 24]) AS h ORDER BY abs(extract(epoch FROM s.w) - h * 3600), h LIMIT 1))
  FROM (SELECT COALESCE(
      (SELECT x.expires_at - x.created_at FROM public.offer_history x WHERE x.offer_kind = 'listing' AND x.offer_id = _offer_id AND x.expires_at IS NOT NULL ORDER BY x.id DESC LIMIT 1),
      (SELECT least(greatest(o.expires_at - o.created_at, interval '1 hour'), interval '24 hours') FROM public.offers o WHERE o.id = _offer_id)) AS w) s $$;
REVOKE ALL ON FUNCTION public.listing_offer_window(uuid) FROM PUBLIC, anon, authenticated;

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

CREATE OR REPLACE FUNCTION public.offer_history_record() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE me uuid := auth.uid(); ev text; amt bigint; prev bigint; b uuid; s uuid; who text;
BEGIN
  IF TG_TABLE_NAME = 'offers' THEN
    b := NEW.buyer_id; s := NEW.seller_id; amt := round(NEW.amount * 100);
    IF TG_OP = 'INSERT' THEN ev := 'offered';
    ELSIF NEW.status IS DISTINCT FROM OLD.status OR NEW.counter_amount IS DISTINCT FROM OLD.counter_amount THEN
      ev := CASE NEW.status WHEN 'countered' THEN 'seller_countered' WHEN 'accepted' THEN 'accepted' WHEN 'rejected' THEN 'declined'
                            WHEN 'cancelled' THEN CASE WHEN OLD.status = 'accepted' THEN 'released' ELSE 'withdrawn' END
                            WHEN 'expired' THEN CASE WHEN OLD.status = 'accepted' THEN 'released' ELSE 'expired' END
                            WHEN 'pending' THEN CASE WHEN OLD.status = 'countered' THEN 'buyer_countered' END END;   -- the buyer answered a counter with a new price
      IF NEW.status = 'countered' THEN amt := round(NEW.counter_amount * 100); prev := round(OLD.amount * 100);
      ELSIF NEW.amount IS DISTINCT FROM OLD.amount THEN prev := round(OLD.amount * 100); END IF;
    END IF;
  ELSE
    b := NEW.buyer_id; s := NEW.owner_id; amt := NEW.amount_cents;
    IF TG_OP = 'INSERT' THEN ev := 'offered';
    ELSIF NEW.paid_at IS NOT NULL AND OLD.paid_at IS NULL THEN ev := 'paid';
    ELSIF NEW.status IS DISTINCT FROM OLD.status OR NEW.counter_cents IS DISTINCT FROM OLD.counter_cents OR NEW.amount_cents IS DISTINCT FROM OLD.amount_cents THEN
      ev := CASE NEW.status WHEN 'countered' THEN CASE WHEN NEW.turn = 'buyer' THEN 'seller_countered' ELSE 'buyer_countered' END
                            WHEN 'accepted' THEN 'accepted' WHEN 'declined' THEN 'declined'
                            WHEN 'cancelled' THEN CASE WHEN OLD.status = 'accepted' THEN 'released' ELSE 'withdrawn' END
                            WHEN 'expired' THEN CASE WHEN OLD.status = 'accepted' THEN 'released' ELSE 'expired' END END;
      IF NEW.status = 'countered' AND NEW.turn = 'buyer' THEN amt := NEW.counter_cents; prev := OLD.amount_cents;
      ELSIF NEW.amount_cents IS DISTINCT FROM OLD.amount_cents THEN prev := OLD.amount_cents; END IF;
    END IF;
  END IF;
  IF ev IS NULL THEN RETURN NULL; END IF;
  who := CASE WHEN ev IN ('expired', 'released', 'paid') OR me IS NULL THEN 'system' WHEN me = b THEN 'buyer' WHEN me = s THEN 'seller' ELSE 'system' END;
  INSERT INTO public.offer_history(offer_kind, offer_id, buyer_id, seller_id, event, by_role, amount_cents, previous_cents, expires_at)
  VALUES (CASE WHEN TG_TABLE_NAME = 'offers' THEN 'listing' ELSE 'vault' END, NEW.id, b, s, ev, who, amt, prev,
          CASE WHEN ev IN ('offered', 'seller_countered', 'buyer_countered') THEN NEW.expires_at END);
  RETURN NULL;
END $$;

CREATE FUNCTION public.buyer_counter_listing_offer(_offer_id uuid, _amount numeric) RETURNS jsonb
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
REVOKE ALL ON FUNCTION public.buyer_counter_listing_offer(uuid, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.buyer_counter_listing_offer(uuid, numeric) TO authenticated, service_role;
