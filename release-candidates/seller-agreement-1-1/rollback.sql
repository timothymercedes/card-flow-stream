-- Withdraws the 1.1 acceptance requirement and the pause on new purchases, bids and offers. Removes no record.
DROP TRIGGER IF EXISTS a01_seller_agreement_pause ON public.orders;
DROP TRIGGER IF EXISTS a01_seller_agreement_pause ON public.listing_bids;
DROP TRIGGER IF EXISTS a01_seller_agreement_pause ON public.offers;
DROP FUNCTION IF EXISTS public.listing_seller_agreement_pause();
DROP FUNCTION IF EXISTS public.listing_sales_paused(uuid);
DROP FUNCTION IF EXISTS public.seller_sales_paused(uuid);
UPDATE public.profiles SET seller_agreement_review_required = false
 WHERE seller_agreement_review_required IS TRUE AND seller_agreement_accepted_at IS NOT NULL AND seller_agreement_version IS DISTINCT FROM '1.1';
