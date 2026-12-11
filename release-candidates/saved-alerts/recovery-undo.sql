-- Reverses recovery.sql.
DROP TRIGGER IF EXISTS listings_saved_item_alerts ON public.listings;
CREATE TRIGGER listings_saved_item_alerts AFTER UPDATE OF price, buy_now_price, quantity, sold_count, accepts_trades ON public.listings
  FOR EACH ROW EXECUTE FUNCTION public.notify_saved_listing_changes();
GRANT EXECUTE ON FUNCTION public.set_listing_alerts(uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.saved_auction_ending_alerts_due(integer) TO service_role;
