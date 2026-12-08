-- Undoes all five parts (each block can also be run on its own). Nothing is deleted: the patch adds no table,
-- column or record of its own, so removing the guards returns the database to exactly the rules recorded on
-- Dec 8 2026. Offers, bids, giveaways, winners, tips, claims and audit entries written while the patch was
-- applied all stay as they are. Safe to run at any time, before or after real activity.
-- NOTE for part 3: undo it only together with the app version that draws in the host's browser; the current
-- Preview app detects that the draw function is missing and falls back by itself.
DROP TRIGGER IF EXISTS a_insurance_claims_browser_guard ON public.insurance_claims;
DROP FUNCTION IF EXISTS public.insurance_claims_browser_guard();
DROP TRIGGER IF EXISTS a_stream_tips_browser_guard ON public.stream_tips;
DROP FUNCTION IF EXISTS public.stream_tips_browser_guard();
DROP TRIGGER IF EXISTS z_giveaways_winner_audit ON public.giveaways;
DROP FUNCTION IF EXISTS public.giveaways_winner_audit();
DROP TRIGGER IF EXISTS a_giveaways_browser_guard ON public.giveaways;
DROP FUNCTION IF EXISTS public.giveaways_browser_guard();
DROP FUNCTION IF EXISTS public.draw_giveaway_winner(uuid);
DROP TRIGGER IF EXISTS a_listing_bids_browser_guard ON public.listing_bids;
DROP FUNCTION IF EXISTS public.listing_bids_browser_guard();
DROP TRIGGER IF EXISTS a_offers_browser_guard ON public.offers;
DROP FUNCTION IF EXISTS public.offers_browser_guard();
