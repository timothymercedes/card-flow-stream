-- Speed-only additions (work package 1, item 9). REVIEW CANDIDATE: not applied to the live database.
-- Adds five lookups ("indexes"). No table, column, rule or record changes; results of every read stay identical.
-- Chosen from the slowest requests the live database recorded (Dec 11 2026):

-- PB Bazaar home and search read published products newest first. Recorded: 4.2 s and 5.9 s on average per read.
CREATE INDEX IF NOT EXISTS bazaar_products_status_published_idx ON public.bazaar_products (status, published_at DESC);

-- The background catalog check asks "which approved supplier items were never checked / were checked longest ago".
-- Recorded: 544,169 reads at 27.8 ms and 540,288 reads at 13.6 ms — about 6.2 hours of database time in total.
CREATE INDEX IF NOT EXISTS bazaar_spl_never_synced_idx ON public.bazaar_supplier_product_links (supplier_id, review_status, sync_status, created_at) WHERE last_synced_at IS NULL;
CREATE INDEX IF NOT EXISTS bazaar_spl_last_synced_idx ON public.bazaar_supplier_product_links (supplier_id, review_status, last_synced_at);
-- "Do we already have these supplier item codes?" Recorded: 7,385 reads at 59 ms.
CREATE INDEX IF NOT EXISTS bazaar_spl_supplier_sku_idx ON public.bazaar_supplier_product_links (supplier_id, supplier_sku);
-- "The latest supplier event of this kind" over 824,000 records. Recorded: 27,654 reads at 6.4 ms.
CREATE INDEX IF NOT EXISTS bazaar_supplier_events_kind_idx ON public.bazaar_supplier_events (supplier_id, event_type, created_at DESC);
