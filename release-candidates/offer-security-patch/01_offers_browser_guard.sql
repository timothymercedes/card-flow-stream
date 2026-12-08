-- REVIEW CANDIDATE ONLY. Not a migration; never applied automatically and never imported by application code.
-- EMERGENCY SECURITY PATCH, part 1 of 5: Marketplace listing offers. Standalone: adds no column, table, status
-- or feature, changes no row, and does not depend on (or switch on) any counteroffer work.
--
-- What is open on the live site today (read-only check, Dec 8 2026):
--  (a) "Sellers update offers" lets a seller's browser rewrite ANY column of an offer on their listing: raise
--      the amount a buyer offered (the accepted-offer checkout charges offers.amount), mark it accepted without
--      the acceptance function, reopen a declined offer, or move it to another buyer or listing.
--  (b) "Buyers create offers" only checks the buyer; a buyer's browser can insert an offer already marked
--      accepted, with any amount, any seller, any expiry and a creation time in the future. The accepted-offer
--      checkout pays the NEWEST accepted offer for that buyer and listing, so a forged low "accepted" offer
--      planted before the seller accepts the real one would be the price charged.
--
-- After this, from a browser (the signed-in or signed-out database roles only):
--   creating  — always starts pending, timestamped by the database, addressed to the listing's real seller,
--               never on one's own listing, and lasting exactly 1, 2, 6, 12 or 24 hours — the lengths buyers
--               choose today. The database stamps the expiry from its own clock (the nearest of those five
--               to what the screen sent, so a phone with a slightly wrong clock is not turned away); anything
--               longer than 24 hours, already expired, or with no chosen length is refused. The older
--               48-hour column default is left as it is but can no longer be reached from a browser.
--   changing  — the one remaining action is declining a pending offer (what the Decline buttons do today).
-- Accepting, releasing and expiring keep working unchanged: they run inside accept_listing_offer,
-- release_accepted_offer and listing_close_followups, which execute as the database owner, and the trusted
-- server role is not restricted.
CREATE OR REPLACE FUNCTION public.offers_browser_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE _seller uuid; _secs numeric; _h int;
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status IS DISTINCT FROM 'pending' THEN
      RAISE EXCEPTION 'A new offer always starts as pending' USING ERRCODE = '42501';
    END IF;
    SELECT l.seller_id INTO _seller FROM public.listings l WHERE l.id = NEW.listing_id;
    IF _seller IS NULL OR NEW.seller_id IS DISTINCT FROM _seller THEN
      RAISE EXCEPTION 'An offer must be addressed to the seller of that listing' USING ERRCODE = '42501';
    END IF;
    IF NEW.buyer_id = _seller THEN
      RAISE EXCEPTION 'You cannot make an offer on your own listing' USING ERRCODE = '42501';
    END IF;
    NEW.created_at := now();
    _secs := extract(epoch FROM (NEW.expires_at - now()));
    IF _secs IS NULL OR _secs <= 0 OR _secs > 24 * 3600 + 1800 THEN
      RAISE EXCEPTION 'An offer must expire in 1, 2, 6, 12 or 24 hours' USING ERRCODE = '42501';
    END IF;
    SELECT h INTO _h FROM unnest(ARRAY[1, 2, 6, 12, 24]) AS h ORDER BY abs(_secs - h * 3600), h LIMIT 1;
    NEW.expires_at := now() + make_interval(hours => _h);
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW) - 'status') IS DISTINCT FROM (to_jsonb(OLD) - 'status')
     OR NOT (NEW.status = OLD.status OR (OLD.status = 'pending' AND NEW.status = 'rejected')) THEN
    RAISE EXCEPTION 'Offers can only be declined here; amounts and outcomes are set by PullBid Live' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.offers_browser_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS a_offers_browser_guard ON public.offers;
CREATE TRIGGER a_offers_browser_guard BEFORE INSERT OR UPDATE ON public.offers FOR EACH ROW EXECUTE FUNCTION public.offers_browser_guard();
