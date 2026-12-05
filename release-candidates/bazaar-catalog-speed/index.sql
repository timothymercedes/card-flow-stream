-- CANDIDATE — NOT APPLIED.
CREATE INDEX IF NOT EXISTS bazaar_products_store_created_idx ON public.bazaar_products (store_id, created_at DESC, id);
