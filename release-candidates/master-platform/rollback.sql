-- Undoes every candidate in reverse order. Records in the new tables are removed with them, so export first
-- if any exist. Existing tables keep all their rows; only the columns these candidates added are removed.
-- 08
DROP FUNCTION IF EXISTS public.buyer_answer_listing_counter(uuid, boolean);
DROP FUNCTION IF EXISTS public.seller_counter_listing_offer(uuid, numeric);
UPDATE public.offers SET status = 'pending' WHERE status = 'countered';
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
-- 03
DROP TRIGGER IF EXISTS trg_vault_offers_close_on_disable ON public.vault_cards;
DROP TRIGGER IF EXISTS a_vault_reserved_guard ON public.vault_cards;
DROP FUNCTION IF EXISTS public.vault_offers_close_on_disable(), public.release_vault_offer(uuid, text), public.respond_vault_offer(uuid, text, bigint),
  public.create_vault_offer(uuid, uuid, bigint), public.vault_offer_notify(uuid, text, text), public.vault_offer_card_ok(public.vault_cards, uuid, boolean), public.vault_reserved_guard();
DROP TABLE IF EXISTS public.vault_offer_items, public.vault_offers, public.vault_offer_settings;
ALTER TABLE public.vault_cards DROP COLUMN IF EXISTS reserved_offer_id, DROP COLUMN IF EXISTS whole_offer_excluded;
-- 02
DROP TRIGGER IF EXISTS trg_vault_heart_availability ON public.vault_cards;
DROP FUNCTION IF EXISTS public.vault_heart_availability_notice(), public.vault_heart_summary(uuid[]), public.set_vault_heart(uuid, boolean), public.vault_card_visible_to(uuid, text, uuid);
DROP TABLE IF EXISTS public.vault_heart_notices, public.vault_card_hearts;
-- 01: back to the state read on Dec 8 2026 (visitors and members may read every column; row rules still apply)
DROP FUNCTION IF EXISTS public.my_vault_cards();
GRANT SELECT ON public.vault_cards TO anon, authenticated;
