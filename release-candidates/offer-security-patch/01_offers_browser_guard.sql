-- REVIEW CANDIDATE ONLY. Not a migration; never applied automatically and never imported by application code.
-- EMERGENCY SECURITY PATCH, part 1 of 2: Marketplace listing offers. Standalone: adds no column, table, status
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
--               never on one's own listing, and expiring within 48 hours (screens offer 1-24 hours).
--   changing  — the one remaining action is declining a pending offer (what the Decline buttons do today).
-- Accepting, releasing and expiring keep working unchanged: they run inside accept_listing_offer,
-- release_accepted_offer and listing_close_followups, which execute as the database owner, and the trusted
-- server role is not restricted.
CREATE OR REPLACE FUNCTION public.offers_browser_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE _seller uuid;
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
    IF NEW.expires_at IS NULL OR NEW.expires_at <= now() OR NEW.expires_at > now() + interval '48 hours' THEN
      RAISE EXCEPTION 'An offer must expire within 48 hours' USING ERRCODE = '42501';
    END IF;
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
