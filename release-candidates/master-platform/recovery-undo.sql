-- Switches back on exactly what recovery.sql switched off. Touches no record. Blocks match recovery.sql.
-- A
GRANT EXECUTE ON FUNCTION public.set_vault_heart(uuid, boolean) TO authenticated;
ALTER TABLE public.vault_cards ENABLE TRIGGER trg_vault_heart_availability;
-- B
GRANT EXECUTE ON FUNCTION public.create_vault_offer(uuid, uuid, bigint, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.respond_vault_offer(uuid, text, bigint) TO authenticated;
ALTER TABLE public.vault_cards ENABLE TRIGGER trg_vault_offers_close_on_disable;
-- C
GRANT EXECUTE ON FUNCTION public.seller_counter_listing_offer(uuid, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.buyer_answer_listing_counter(uuid, boolean, numeric) TO authenticated;
-- D
GRANT EXECUTE ON FUNCTION public.get_public_recently_sold_v2(integer, text, text) TO anon, authenticated;
-- E
ALTER TABLE public.platform_revenue ENABLE TRIGGER zz_protection_reserve_on_revenue;
-- F
ALTER TABLE public.listing_bids ENABLE TRIGGER trg_bids_refuse_when_held;
ALTER TABLE public.offers ENABLE TRIGGER trg_offers_refuse_when_held;
ALTER TABLE public.offers ENABLE TRIGGER trg_offers_accept_refuse_when_held;
-- G: re-run schema/07_seller_processing_payout.sql
-- H
ALTER TABLE public.listings ENABLE TRIGGER zz_listing_auction_bid_lock;
ALTER TABLE public.offers ENABLE TRIGGER trg_offers_refuse_on_bid_auction;
ALTER TABLE public.listing_bids ENABLE TRIGGER zz_listing_bid_closes_offers;
-- I
ALTER TABLE public.orders ENABLE TRIGGER zzz_vault_restore_open_cases;
GRANT EXECUTE ON FUNCTION public.resolve_vault_restore(uuid, text, text) TO authenticated;
