-- Undoes both parts. Nothing is deleted: the patch adds no table, column or record, so removing the two
-- guards returns the database to exactly the rules recorded on Dec 8 2026. Offers and bids created while the
-- patch was applied stay as they are. Safe to run at any time, before or after real activity.
DROP TRIGGER IF EXISTS a_listing_bids_browser_guard ON public.listing_bids;
DROP FUNCTION IF EXISTS public.listing_bids_browser_guard();
DROP TRIGGER IF EXISTS a_offers_browser_guard ON public.offers;
DROP FUNCTION IF EXISTS public.offers_browser_guard();
