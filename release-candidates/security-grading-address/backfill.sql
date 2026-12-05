-- CANDIDATE, NOT APPLIED. Separate approval: moves the address of orders that were ALREADY cancelled or
-- refunded before apply.sql (4 orders on Dec 5 2026). It rewrites nothing else, but it is an update on
-- orders, so every existing order trigger runs for those rows.
UPDATE public.orders SET ship_name = ship_name
WHERE (status = 'cancelled' OR payment_status IN ('cancelled', 'refunded'))
  AND (ship_name IS NOT NULL OR ship_address IS NOT NULL OR ship_city IS NOT NULL OR ship_zip IS NOT NULL);
