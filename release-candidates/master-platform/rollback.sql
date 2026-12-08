-- REHEARSAL-ONLY FULL UNDO. This file removes the new tables and columns, and with them every record they
-- hold. It exists to prove, on the throwaway copy, that the candidates can be removed completely BEFORE any
-- real activity. Once real customers have used these features it must NOT be used: use recovery.sql, which
-- switches the features off and keeps every record. The check below enforces that: outside the rehearsal
-- this file stops at once if a single offer, heart, hold, history entry, reserve entry or case exists.
DO $guard$
DECLARE _n bigint := 0; _t text; _c bigint;
BEGIN
  IF coalesce(current_setting('pullbid.rehearsal', true), '') = 'on' THEN RETURN; END IF;
  FOREACH _t IN ARRAY ARRAY['vault_card_hearts','vault_heart_notices','vault_offers','vault_offer_items','offer_history',
    'protection_reserve_ledger','protection_reserve_settings_history','payment_recovery_cases','payment_recovery_events','vault_restore_cases'] LOOP
    IF to_regclass('public.' || _t) IS NOT NULL THEN EXECUTE format('SELECT count(*) FROM public.%I', _t) INTO _c; _n := _n + _c; END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'offers' AND column_name = 'counter_amount') THEN
    EXECUTE $q$SELECT count(*) FROM public.offers WHERE counter_amount IS NOT NULL OR status = 'countered'$q$ INTO _c; _n := _n + _c;
  END IF;
  IF _n > 0 THEN
    RAISE EXCEPTION 'Refused: % real record(s) exist. A destructive undo is not allowed once records exist; run recovery.sql instead (it keeps everything).', _n;
  END IF;
END $guard$;
-- 13
DROP TRIGGER IF EXISTS zzz_vault_restore_open_cases ON public.orders;
DROP FUNCTION IF EXISTS public.resolve_vault_restore(uuid, text, text), public.vault_restore_open_cases(), public.vault_restore_apply(uuid, uuid);
DROP TABLE IF EXISTS public.vault_restore_cases;
DROP FUNCTION IF EXISTS public.vault_restore_block_change();
-- 12
DROP TRIGGER IF EXISTS zz_listing_bid_closes_offers ON public.listing_bids;
DROP TRIGGER IF EXISTS trg_offers_refuse_on_bid_auction ON public.offers;
DROP TRIGGER IF EXISTS zz_listing_auction_bid_lock ON public.listings;
DROP FUNCTION IF EXISTS public.listing_bid_closes_offers(), public.offers_refuse_on_bid_auction(), public.listing_auction_bid_lock(), public.listing_has_live_bid(uuid);
-- 11 (restores the read rights recorded Dec 8 2026)
REVOKE SELECT (id, trade_id, owner_side, owner_id, vault_card_id, card_name, card_image_url, created_at) ON public.trade_items FROM authenticated;
GRANT SELECT ON public.trade_items TO anon, authenticated;
-- 10 (the history of offers made while this was applied is removed with it; export first if any exists)
DROP TRIGGER IF EXISTS zz_offer_history ON public.offers;
DROP TRIGGER IF EXISTS zz_offer_history ON public.vault_offers;
DROP FUNCTION IF EXISTS public.offer_history_record();
DROP TABLE IF EXISTS public.offer_history;
DROP FUNCTION IF EXISTS public.offer_history_block_change();
-- 09
DROP TRIGGER IF EXISTS a_vault_held_item_guard ON public.trade_card_locks;
DROP TRIGGER IF EXISTS a_vault_held_item_guard ON public.auction_queue;
DROP TRIGGER IF EXISTS a_vault_held_item_guard ON public.listings;
DROP TRIGGER IF EXISTS a_vault_held_item_guard ON public.vault_cards;
DROP TRIGGER IF EXISTS zz_vault_offer_order_outcome ON public.orders;
DROP TRIGGER IF EXISTS a_vault_offer_order_guard ON public.orders;
DROP FUNCTION IF EXISTS public.vault_held_item_guard(), public.expire_unpaid_vault_offers(integer), public.vault_offer_order_outcome(), public.vault_offer_order_guard(), public.release_vault_offer(uuid, text, uuid, text);
-- 08
DROP TRIGGER IF EXISTS a_offers_browser_guard ON public.offers;
DROP FUNCTION IF EXISTS public.offers_browser_guard();
DROP FUNCTION IF EXISTS public.buyer_answer_listing_counter(uuid, boolean, numeric);
DROP FUNCTION IF EXISTS public.seller_counter_listing_offer(uuid, numeric);
UPDATE public.offers SET status = 'pending' WHERE status = 'countered';   -- a waiting counter goes back to the buyer's own offer
ALTER TABLE public.offers DROP CONSTRAINT IF EXISTS offers_status_check_v3;
ALTER TABLE public.offers ADD CONSTRAINT offers_status_check_v2 CHECK (status = ANY (ARRAY['pending', 'accepted', 'rejected', 'cancelled', 'expired']));
ALTER TABLE public.offers DROP COLUMN IF EXISTS counter_amount, DROP COLUMN IF EXISTS buyer_agreed_at;
-- 07: the live copy read on Dec 8 2026
CREATE OR REPLACE FUNCTION public.assert_order_payout_consistent() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  _subtotal numeric;
  _commission numeric;
  _payout numeric;
  _drift numeric;
  _tax numeric;
  _charged numeric;
BEGIN
  IF NEW.payment_status <> 'paid' THEN
    RETURN NEW;
  END IF;
  IF NEW.commission_amount IS NULL OR NEW.seller_payout_amount IS NULL THEN
    RETURN NEW;
  END IF;

  _subtotal := COALESCE(NEW.amount, 0) - COALESCE(NEW.shipping_amount, 0);
  _commission := COALESCE(NEW.commission_amount, 0);
  _payout := COALESCE(NEW.seller_payout_amount, 0);
  _tax := COALESCE(NEW.tax_cents, 0)::numeric / 100;
  _charged := COALESCE(NEW.final_charged_total_cents, 0)::numeric / 100;
  _drift := ABS((_commission + _payout) - _subtotal);

  IF _drift > 0.02 THEN
    RAISE EXCEPTION 'order % payout inconsistent: subtotal=% commission=% payout=% drift=%',
      NEW.id, _subtotal, _commission, _payout, _drift;
  END IF;

  IF _payout > _subtotal + 0.02 THEN
    RAISE EXCEPTION 'order % seller payout (%) exceeds subtotal (%)', NEW.id, _payout, _subtotal;
  END IF;

  IF _tax > 0 AND COALESCE(NEW.tax_jurisdiction, '') = '' THEN
    RAISE EXCEPTION 'order % has tax without jurisdiction', NEW.id;
  END IF;

  IF _charged > 0 AND _charged + 0.02 < COALESCE(NEW.amount, 0) + _tax THEN
    RAISE EXCEPTION 'order % charged total (%) is below order amount plus tax (%)',
      NEW.id, _charged, COALESCE(NEW.amount, 0) + _tax;
  END IF;

  RETURN NEW;
END;
$function$;
-- 06
DROP TRIGGER IF EXISTS trg_offers_accept_refuse_when_held ON public.offers;
DROP TRIGGER IF EXISTS trg_offers_refuse_when_held ON public.offers;
DROP TRIGGER IF EXISTS trg_bids_refuse_when_held ON public.listing_bids;
DROP FUNCTION IF EXISTS public.listing_refuse_when_fully_held();
DROP FUNCTION IF EXISTS public.listing_units_free(uuid);
-- 05
DROP TRIGGER IF EXISTS zz_protection_reserve_on_revenue ON public.platform_revenue;
DROP FUNCTION IF EXISTS public.owner_reserve_reconcile(), public.owner_reserve_adjust(bigint, text), public.owner_reserve_record_use(text, bigint, uuid, text),
  public.owner_reserve_record_funding(bigint, text, text), public.owner_reserve_set_allocation(integer, text, boolean), public.owner_reserve_settings_history(),
  public.owner_reserve_entries(integer, timestamptz), public.owner_reserve_overview(), public.protection_reserve_on_revenue(), public.protection_reserve_record(uuid);
DROP TABLE IF EXISTS public.protection_reserve_ledger, public.protection_reserve_settings_history, public.protection_reserve_settings;
DROP FUNCTION IF EXISTS public.protection_reserve_block_change();
-- 04
DROP FUNCTION IF EXISTS public.get_public_recently_sold_v2(integer, text, text);
-- 03 (orders keep every row; only the link column added here is removed)
DROP INDEX IF EXISTS public.orders_one_per_vault_offer;
ALTER TABLE public.orders DROP COLUMN IF EXISTS vault_offer_id;
DROP TRIGGER IF EXISTS trg_vault_offers_close_on_disable ON public.vault_cards;
DROP TRIGGER IF EXISTS a_vault_reserved_guard ON public.vault_cards;
DROP FUNCTION IF EXISTS public.vault_offers_close_on_disable(), public.respond_vault_offer(uuid, text, bigint),
  public.create_vault_offer(uuid, uuid, bigint, integer), public.vault_offer_notify(uuid, text, text), public.vault_offer_card_ok(public.vault_cards, uuid, boolean), public.vault_reserved_guard();
DROP TABLE IF EXISTS public.vault_offer_items, public.vault_offers, public.vault_offer_settings;
ALTER TABLE public.vault_cards DROP COLUMN IF EXISTS reserved_offer_id, DROP COLUMN IF EXISTS whole_offer_excluded;
-- 02
DROP TRIGGER IF EXISTS trg_vault_heart_availability ON public.vault_cards;
DROP FUNCTION IF EXISTS public.vault_heart_availability_notice(), public.vault_heart_summary(uuid[]), public.set_vault_heart(uuid, boolean), public.vault_card_visible_to(uuid, text, uuid);
DROP TABLE IF EXISTS public.vault_heart_notices, public.vault_card_hearts;
-- 01: back to the state read on Dec 8 2026 (visitors and members may read every column; row rules still apply)
DROP FUNCTION IF EXISTS public.my_vault_cards();
GRANT SELECT ON public.vault_cards TO anon, authenticated;
-- 08b (after 09 is gone: its payment outcome function is the only caller)
DROP FUNCTION IF EXISTS public.advance_payment_recovery(uuid, text, text, bigint, text),
  public.record_payment_recovery(text, text, text, uuid, bigint, uuid, uuid, uuid, uuid, uuid, jsonb), public.payment_recovery_notify(uuid, text);
DROP TABLE IF EXISTS public.payment_recovery_events, public.payment_recovery_cases;
DROP FUNCTION IF EXISTS public.payment_recovery_block_change();

