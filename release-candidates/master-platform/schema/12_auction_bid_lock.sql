-- REVIEW CANDIDATE ONLY. Not a migration; never applied automatically and never imported by application code.
-- Auction protection (owner rule, Dec 8 2026): once an auction has a valid bid, it can only end as an auction.
-- Today (read-only check, Dec 8 2026) Buy Now is already refused once bidding has started, but a seller can still
-- ACCEPT AN OFFER on that auction, and a trade can still take the item: both close the listing as "sold early"
-- and the bidders lose. After this, while an active auction has a bid:
--   - it cannot be closed by an offer or a trade, by any route (every route ends in closing the listing);
--   - no new offer or counteroffer can be made on it, and offers still waiting are declined when the first bid lands;
--   - its seller cannot switch the auction off from a browser.
-- The auction's own conclusion, staff resolution and a sale already paid for are untouched.
CREATE FUNCTION public.listing_has_live_bid(_listing_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.listings l WHERE l.id = _listing_id AND l.is_auction AND l.auction_status = 'active' AND l.closed_at IS NULL
                   AND EXISTS (SELECT 1 FROM public.listing_bids b WHERE b.listing_id = l.id)) $$;

CREATE FUNCTION public.listing_auction_bid_lock() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT (OLD.is_auction AND OLD.auction_status = 'active' AND OLD.closed_at IS NULL) THEN RETURN NEW; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.listing_bids b WHERE b.listing_id = OLD.id) THEN RETURN NEW; END IF;
  IF NEW.closed_at IS NOT NULL AND NEW.closed_by IN ('offer', 'trade') THEN
    RAISE EXCEPTION 'This auction already has a bid, so it can only end as an auction.' USING ERRCODE = 'P0001';
  END IF;
  IF session_user = 'authenticator' AND coalesce(current_setting('request.jwt.claims', true)::jsonb->>'role', '') IN ('anon', 'authenticated')
     AND (NEW.is_auction IS DISTINCT FROM OLD.is_auction OR NEW.listing_type IS DISTINCT FROM OLD.listing_type) THEN
    RAISE EXCEPTION 'This auction already has a bid, so its selling method cannot be changed.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
-- Named to run after the existing sell-out trigger, which may set closed_at/closed_by on the same update.
CREATE TRIGGER zz_listing_auction_bid_lock BEFORE UPDATE ON public.listings FOR EACH ROW EXECUTE FUNCTION public.listing_auction_bid_lock();

CREATE FUNCTION public.offers_refuse_on_bid_auction() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NOT (NEW.status IN ('accepted', 'countered') AND NEW.status IS DISTINCT FROM OLD.status) THEN RETURN NEW; END IF;
  PERFORM 1 FROM public.listings l WHERE l.id = NEW.listing_id FOR UPDATE;      -- same lock as bidding, so they queue
  IF public.listing_has_live_bid(NEW.listing_id) THEN
    RAISE EXCEPTION 'This auction already has a bid, so offers are closed until it ends.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_offers_refuse_on_bid_auction BEFORE INSERT OR UPDATE OF status ON public.offers FOR EACH ROW EXECUTE FUNCTION public.offers_refuse_on_bid_auction();

-- The first bid closes the offers still waiting on that auction and tells those buyers why.
CREATE FUNCTION public.listing_bid_closes_offers() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r record;
BEGIN
  IF NOT public.listing_has_live_bid(NEW.listing_id) THEN RETURN NULL; END IF;
  FOR r IN UPDATE public.offers SET status = 'rejected' WHERE listing_id = NEW.listing_id AND status IN ('pending', 'countered') RETURNING buyer_id LOOP
    BEGIN
      PERFORM public.notify_user(_user_id => r.buyer_id, _type => 'offer', _category => 'marketplace',
        _body => 'Bidding has started on an item you made an offer on, so your offer was closed. You can still bid.', _link => '/market/' || NEW.listing_id::text);
    EXCEPTION WHEN OTHERS THEN NULL; END;
  END LOOP;
  RETURN NULL;
END $$;
CREATE TRIGGER zz_listing_bid_closes_offers AFTER INSERT ON public.listing_bids FOR EACH ROW EXECUTE FUNCTION public.listing_bid_closes_offers();
REVOKE ALL ON FUNCTION public.listing_auction_bid_lock(), public.offers_refuse_on_bid_auction(), public.listing_bid_closes_offers() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.listing_has_live_bid(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.listing_has_live_bid(uuid) TO authenticated, service_role;
