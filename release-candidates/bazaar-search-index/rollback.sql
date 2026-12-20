-- Removes the search step and its three lookups. No record is touched; the site notices the step is gone and
-- searches the way it does today.
DROP FUNCTION IF EXISTS public.bazaar_search_product_ids(text, text, integer, integer);
DROP INDEX IF EXISTS public.bazaar_products_title_trgm_idx;
DROP INDEX IF EXISTS public.bazaar_products_brand_trgm_idx;
DROP INDEX IF EXISTS public.bazaar_products_department_trgm_idx;
