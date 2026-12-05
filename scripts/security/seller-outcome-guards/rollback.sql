-- Removes the candidate guards; nothing else is touched.
DROP TRIGGER IF EXISTS a_orders_seller_outcome_guard ON public.orders;
DROP FUNCTION IF EXISTS public.orders_seller_outcome_guard();
DROP TRIGGER IF EXISTS a_listings_bid_sold_guard ON public.listings;
DROP FUNCTION IF EXISTS public.listings_bid_sold_guard();
DROP FUNCTION IF EXISTS public.listing_has_bids(uuid);
