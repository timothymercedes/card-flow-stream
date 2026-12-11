-- Removes the five speed-only lookups. No record is touched.
DROP INDEX IF EXISTS public.bazaar_products_status_published_idx;
DROP INDEX IF EXISTS public.bazaar_spl_never_synced_idx;
DROP INDEX IF EXISTS public.bazaar_spl_last_synced_idx;
DROP INDEX IF EXISTS public.bazaar_spl_supplier_sku_idx;
DROP INDEX IF EXISTS public.bazaar_supplier_events_kind_idx;
