-- Switch off the new entry points while retaining every collected view and all existing records.
REVOKE ALL ON FUNCTION public.record_bazaar_product_view(uuid) FROM PUBLIC, anon, authenticated, service_role;
DROP FUNCTION public.bazaar_popular_product_ids(uuid, integer, integer);
-- The application sees the ranking step as absent and returns to orders/checkouts only.
-- The internal view table deliberately remains intact; no data-destructive rollback.
