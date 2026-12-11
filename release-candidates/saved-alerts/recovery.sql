-- Switch-off that keeps every record: price-drop, back-in-stock, trade and auction-ending alerts stop and the per-item switch closes.
-- The column, the alert history and every saved item stay. The two repaired notice steps are deliberately
-- NOT put back: the earlier wishlist step refused sellers' new listings, so restoring it is not a safe recovery.
DROP TRIGGER IF EXISTS listings_saved_item_alerts ON public.listings;
REVOKE EXECUTE ON FUNCTION public.set_listing_alerts(uuid, boolean) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.saved_auction_ending_alerts_due(integer) FROM service_role;
