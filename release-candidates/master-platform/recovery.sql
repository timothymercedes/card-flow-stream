-- PRODUCTION RECOVERY: SWITCH OFF, KEEP EVERYTHING. Review candidate; not applied automatically.
-- This is the only undo allowed once real customers have used the Master Platform features. Rules it follows:
--   * no DROP TABLE, no DROP COLUMN, no DELETE, no UPDATE of any customer record;
--   * a feature is switched off by closing its entry points to browsers (REVOKE EXECUTE) and by pausing its
--     automatic steps (DISABLE TRIGGER) — both are reversed exactly by recovery-undo.sql;
--   * everything that protects money or records already in flight stays ON: holds on accepted offers, the
--     one-order-per-offer payment guard, the payment outcome step, the timed release, late-payment recovery
--     cases, the permanent offer history, and every "cannot be changed or deleted" rule on record tables;
--   * the earlier (live) version of a replaced function is put back.
-- Each lettered block is independent: run only the blocks for the feature being switched off.

-- A. Vault hearts — no new hearts or un-hearts, no new availability notices. Existing hearts and notices stay
--    stored and the public count stays readable.
REVOKE EXECUTE ON FUNCTION public.set_vault_heart(uuid, boolean) FROM authenticated;
ALTER TABLE public.vault_cards DISABLE TRIGGER trg_vault_heart_availability;

-- B. Vault offers — no new offers, counters or acceptances from browsers. Offers already accepted keep their
--    hold and can still be paid, or are released after their 30 minutes by the server, exactly as before.
--    Waiting offers are left as they are (not rewritten); they end at their own expiry time.
REVOKE EXECUTE ON FUNCTION public.create_vault_offer(uuid, uuid, bigint, integer) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.respond_vault_offer(uuid, text, bigint) FROM authenticated;
ALTER TABLE public.vault_cards DISABLE TRIGGER trg_vault_offers_close_on_disable;

-- C. Marketplace counteroffers — no new counters and no answers to them. Ordinary offers, Decline, Accept,
--    buyer cancel and the timed release keep working. Countered offers keep their record and expire on time.
REVOKE EXECUTE ON FUNCTION public.seller_counter_listing_offer(uuid, numeric) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.buyer_answer_listing_counter(uuid, boolean, numeric) FROM authenticated;

-- D. Recently Sold (new version) — closed to browsers; it stores nothing, so nothing is lost.
REVOKE EXECUTE ON FUNCTION public.get_public_recently_sold_v2(integer, text, text) FROM anon, authenticated;

-- E. Protection Reserve — stops adding entries. The ledger, the settings and their change history are kept
--    and stay permanent; the Owner's reconciliation can add anything missed after it is switched back on.
ALTER TABLE public.platform_revenue DISABLE TRIGGER zz_protection_reserve_on_revenue;

-- F. Shared selling hold (Buy Now / Offer / Auction together) — returns to today's separate rules.
ALTER TABLE public.listing_bids DISABLE TRIGGER trg_bids_refuse_when_held;
ALTER TABLE public.offers DISABLE TRIGGER trg_offers_refuse_when_held;
ALTER TABLE public.offers DISABLE TRIGGER trg_offers_accept_refuse_when_held;

-- G. Seller-paid processing check — the live paid-order check is put back by recovery-g-live-payout-check.sql
--    (it only replaces one function with the copy read from the live site on Dec 8 2026; it touches no record).

-- H. Auction bid protection — returns to today's rule (an accepted offer may close an auction that has bids).
ALTER TABLE public.listings DISABLE TRIGGER zz_listing_auction_bid_lock;
ALTER TABLE public.offers DISABLE TRIGGER trg_offers_refuse_on_bid_auction;
ALTER TABLE public.listing_bids DISABLE TRIGGER zz_listing_bid_closes_offers;

-- I. Refunded Vault item restoration — no new restore cases are opened and none can be decided. Existing
--    cases and their decisions are kept; items already restored stay as they are (off sale).
ALTER TABLE public.orders DISABLE TRIGGER zzz_vault_restore_open_cases;
REVOKE EXECUTE ON FUNCTION public.resolve_vault_restore(uuid, text, text) FROM authenticated;

-- NEVER switched off by this file (they protect records and money already in motion):
--   payment guard and outcome on Vault offer orders, holds on reserved items, timed release (server only),
--   late-payment recovery cases and events, offer history, the offer/bid/giveaway security guards,
--   Vault value privacy (01) and trade value privacy (11).
