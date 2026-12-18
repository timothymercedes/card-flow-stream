-- Seller agreements version 1.1 (Owner decisions, Dec 18 2026 03:35 and 03:53 UTC). Run when version 1.1 is published.
-- 1. Sellers who accepted an earlier version must accept 1.1 before publishing a listing or starting a sale show
--    (the existing database checks already refuse both while a review is required).
-- 2. Until they accept, NEW purchases, bids and offers on their Marketplace listings are paused. Listings, prices,
--    photographs, descriptions and stock are not touched, and nothing is stored per listing, so accepting 1.1
--    (accept_seller_agreement clears the requirement) returns every listing to sale at once, with no staff step.
-- 3. Not paused: paying an order that already exists, the order of an offer already accepted or an auction already
--    won, shipping, disputes, refunds, withdrawals and support. No seller status, identity check or earlier
--    acceptance record changes. Adds three checks and two read steps; replaces no existing step. Undo: rollback.sql.

CREATE OR REPLACE FUNCTION public.seller_sales_paused(_seller uuid) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $function$
  SELECT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = _seller
    AND p.seller_agreement_accepted_at IS NOT NULL AND p.seller_agreement_review_required IS TRUE)
$function$;
REVOKE ALL ON FUNCTION public.seller_sales_paused(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.seller_sales_paused(uuid) TO service_role;

-- What a listing page may know: only whether new buying is paused on this open Marketplace listing.
CREATE OR REPLACE FUNCTION public.listing_sales_paused(_listing uuid) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $function$
  SELECT COALESCE((SELECT public.seller_sales_paused(l.seller_id) FROM public.listings l
    WHERE l.id = _listing AND COALESCE(l.channel, 'marketplace') = 'marketplace' AND l.closed_at IS NULL), false)
$function$;
REVOKE ALL ON FUNCTION public.listing_sales_paused(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.listing_sales_paused(uuid) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.listing_seller_agreement_pause() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE _seller uuid; _channel text; _winner uuid; _closed timestamptz;
BEGIN
  IF NEW.listing_id IS NULL THEN RETURN NEW; END IF;
  -- On an existing offer only the step that makes it a sale is paused; declining, expiring and countering continue.
  IF TG_TABLE_NAME = 'offers' AND TG_OP = 'UPDATE' THEN
    IF NOT (NEW.status = 'accepted' AND OLD.status IS DISTINCT FROM 'accepted') THEN RETURN NEW; END IF;
  END IF;
  SELECT l.seller_id, l.channel, l.closed_winner_id, l.closed_at INTO _seller, _channel, _winner, _closed
    FROM public.listings l WHERE l.id = NEW.listing_id;
  IF _seller IS NULL OR COALESCE(_channel, 'marketplace') <> 'marketplace' THEN RETURN NEW; END IF;
  IF NOT public.seller_sales_paused(_seller) THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME = 'orders' THEN
    -- A sale agreed before the pause is completed: the listing's recorded winner, or the buyer's accepted offer.
    IF (_closed IS NOT NULL AND _winner IS NOT NULL AND _winner = NEW.buyer_id)
       OR EXISTS (SELECT 1 FROM public.offers o WHERE o.id = NEW.id AND o.listing_id = NEW.listing_id
                    AND o.buyer_id = NEW.buyer_id AND o.status = 'accepted') THEN
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION 'This seller is updating their selling agreement. New purchases, bids and offers on this item are paused for now.' USING ERRCODE = '42501';
END $function$;
REVOKE ALL ON FUNCTION public.listing_seller_agreement_pause() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS a01_seller_agreement_pause ON public.orders;
CREATE TRIGGER a01_seller_agreement_pause BEFORE INSERT ON public.orders FOR EACH ROW EXECUTE FUNCTION public.listing_seller_agreement_pause();
DROP TRIGGER IF EXISTS a01_seller_agreement_pause ON public.listing_bids;
CREATE TRIGGER a01_seller_agreement_pause BEFORE INSERT ON public.listing_bids FOR EACH ROW EXECUTE FUNCTION public.listing_seller_agreement_pause();
DROP TRIGGER IF EXISTS a01_seller_agreement_pause ON public.offers;
CREATE TRIGGER a01_seller_agreement_pause BEFORE INSERT OR UPDATE OF status ON public.offers FOR EACH ROW EXECUTE FUNCTION public.listing_seller_agreement_pause();

-- Ask each affected seller once, and tell each one once (also when this step is run again).
DO $$
DECLARE r record;
  _body constant text := 'The Seller Agreement was updated: you can now withdraw 100% of eligible earnings after delivery. New purchases, bids and offers on your listings are paused until you accept it. Open Sales & Wallet, choose Review and accept, and your listings return to sale right away. Your listings, orders and withdrawals are not changed.';
BEGIN
  UPDATE public.profiles SET seller_agreement_review_required = true
   WHERE seller_agreement_accepted_at IS NOT NULL
     AND seller_agreement_version IS DISTINCT FROM '1.1'
     AND seller_agreement_review_required IS NOT TRUE;
  FOR r IN
    SELECT p.id FROM public.profiles p
     WHERE p.seller_agreement_accepted_at IS NOT NULL AND p.seller_agreement_version IS DISTINCT FROM '1.1'
       AND p.seller_agreement_review_required IS TRUE
       AND NOT EXISTS (SELECT 1 FROM public.notifications n WHERE n.user_id = p.id AND n.type = 'seller_agreement_reaccept' AND n.body = _body)
  LOOP
    BEGIN INSERT INTO public.notifications (user_id, type, body, link) VALUES (r.id, 'seller_agreement_reaccept', _body, '/payouts');
    EXCEPTION WHEN OTHERS THEN RAISE WARNING 'agreement notice not sent for %: %', r.id, SQLERRM; END;
  END LOOP;
END $$;
