-- Applied as migration 0133 with the owner's approval (Dec 5 2026); kept here for the isolated test run.
-- 1) Sellers can no longer set or undo an order's delivered / refunded outcome from the browser.
--    Delivery comes only from carrier tracking (set_order_shipping_status) or the buyer's confirmation
--    (confirm_envelope_received); refunds only from the Stripe-confirmed server path.
-- 2) Sellers can no longer edit a listing's bid, winner, sold or closed figures from the browser.
-- Both guards are SECURITY INVOKER and trust only non-client execution contexts (service role and the
-- table-owner context of SECURITY DEFINER routines), never client-settable settings.

CREATE OR REPLACE FUNCTION public.orders_seller_outcome_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $fn$
BEGIN
  IF current_user NOT IN ('authenticated','anon') THEN RETURN NEW; END IF;
  IF auth.uid() IS DISTINCT FROM OLD.seller_id THEN RETURN NEW; END IF;
  IF NEW.status IS DISTINCT FROM OLD.status
     AND (NEW.status IN ('delivered','refunded') OR OLD.status IN ('delivered','refunded')) THEN
    RAISE EXCEPTION 'Delivered and refunded status is set only by carrier tracking, buyer confirmation or a confirmed refund' USING ERRCODE = '42501';
  END IF;
  IF NEW.delivered_at IS DISTINCT FROM OLD.delivered_at
     OR NEW.shipping_status IS DISTINCT FROM OLD.shipping_status
     OR NEW.first_scan_at IS DISTINCT FROM OLD.first_scan_at
     OR NEW.lost_marked_at IS DISTINCT FROM OLD.lost_marked_at
     OR NEW.refunded_at IS DISTINCT FROM OLD.refunded_at
     OR NEW.refunded_amount IS DISTINCT FROM OLD.refunded_amount
     OR NEW.refunded_tax_cents IS DISTINCT FROM OLD.refunded_tax_cents THEN
    RAISE EXCEPTION 'Delivery and refund records cannot be changed by the seller' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.orders_seller_outcome_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS a_orders_seller_outcome_guard ON public.orders;
CREATE TRIGGER a_orders_seller_outcome_guard BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.orders_seller_outcome_guard();

-- Bids are hidden from a seller who blocked the bidder, so the guard asks through a definer helper.
CREATE OR REPLACE FUNCTION public.listing_has_bids(_listing_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  SELECT EXISTS (SELECT 1 FROM public.listing_bids WHERE listing_id = _listing_id)
$fn$;
REVOKE ALL ON FUNCTION public.listing_has_bids(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.listing_has_bids(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.listings_bid_sold_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $fn$
BEGIN
  IF current_user NOT IN ('authenticated','anon') THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF COALESCE(NEW.sold_count, 0) <> 0 OR NEW.top_bidder_id IS NOT NULL
       OR NEW.closed_at IS NOT NULL OR NEW.closed_by IS NOT NULL OR NEW.closed_winner_id IS NOT NULL
       OR COALESCE(NEW.auction_status, 'active') IN ('sold','sold_early','ended')
       OR (NEW.current_bid IS NOT NULL AND NEW.current_bid IS DISTINCT FROM NEW.starting_bid) THEN
      RAISE EXCEPTION 'Bid, winner and sold figures are set only by real bids and sales' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.sold_count IS DISTINCT FROM OLD.sold_count
     OR NEW.top_bidder_id IS DISTINCT FROM OLD.top_bidder_id
     OR NEW.closed_at IS DISTINCT FROM OLD.closed_at
     OR NEW.closed_by IS DISTINCT FROM OLD.closed_by
     OR NEW.closed_winner_id IS DISTINCT FROM OLD.closed_winner_id THEN
    RAISE EXCEPTION 'Bid, winner and sold figures are set only by real bids and sales' USING ERRCODE = '42501';
  END IF;
  IF NEW.auction_status IS DISTINCT FROM OLD.auction_status
     AND (NEW.auction_status IN ('sold','sold_early','ended') OR OLD.auction_status IN ('sold','sold_early')) THEN
    RAISE EXCEPTION 'Sold status is set only by a real sale' USING ERRCODE = '42501';
  END IF;
  IF NEW.current_bid IS DISTINCT FROM OLD.current_bid OR NEW.starting_bid IS DISTINCT FROM OLD.starting_bid THEN
    IF OLD.top_bidder_id IS NOT NULL OR public.listing_has_bids(OLD.id) THEN
      RAISE EXCEPTION 'Bid amounts are locked once bidding has started' USING ERRCODE = '42501';
    END IF;
    IF NEW.current_bid IS NOT NULL AND NEW.current_bid IS DISTINCT FROM NEW.starting_bid THEN
      RAISE EXCEPTION 'The current bid changes only when a bid is placed' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF NEW.quantity IS DISTINCT FROM OLD.quantity AND COALESCE(NEW.quantity, 0) < COALESCE(OLD.sold_count, 0) THEN
    RAISE EXCEPTION 'Stock cannot be set below the number already sold' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.listings_bid_sold_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS a_listings_bid_sold_guard ON public.listings;
CREATE TRIGGER a_listings_bid_sold_guard BEFORE INSERT OR UPDATE ON public.listings
  FOR EACH ROW EXECUTE FUNCTION public.listings_bid_sold_guard();
