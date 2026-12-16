-- Owner request Dec 16 2026: switch the buyer-address protection on (the prepared, reviewed step from 0229).
-- Signed-in members lose direct read of ship_name, ship_address, ship_city, ship_zip and label_purchase_started_at on orders;
-- those four address fields are returned only by order_addresses() to the buyer, the Owner/administrators, and the seller of a paid, open order.
-- No row, address or rule is changed or deleted. To switch back: SELECT public.order_address_lock_release();
SELECT public.order_address_lock_apply();