-- REVIEW CANDIDATE ONLY. Not a migration; never applied automatically and never imported by application code.
-- EMERGENCY SECURITY PATCH, part 2 of 5: Marketplace auction bids. Found while reviewing permissions similar to
-- the offer gap; independent of part 1 and can be approved or declined separately.
--
-- What is open on the live site today (read-only check, Dec 8 2026): "Auth users bid" lets any signed-in
-- browser insert a bid record directly, skipping place_listing_bid (the function every Bid button uses, which
-- checks the amount, the auction clock, the seller, and moves the current bid). A directly inserted record:
--   - ends Buy Now on someone else's auction ("Buy Now ended once bidding started") without a real bid,
--   - locks the seller out of correcting the starting bid, and sends "you were outbid" notices,
--   - can be any amount, by the seller on their own listing, and dated at any time.
-- After this a browser cannot write bid records at all; bids are recorded only by place_listing_bid, which
-- runs as the database owner and is unchanged. No row, column or rule of the auction itself changes.
CREATE OR REPLACE FUNCTION public.listing_bids_browser_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    RAISE EXCEPTION 'Bids are placed with the Bid button; bid records cannot be written directly' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.listing_bids_browser_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS a_listing_bids_browser_guard ON public.listing_bids;
CREATE TRIGGER a_listing_bids_browser_guard BEFORE INSERT OR UPDATE ON public.listing_bids FOR EACH ROW EXECUTE FUNCTION public.listing_bids_browser_guard();
