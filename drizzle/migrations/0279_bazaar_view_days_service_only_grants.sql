-- The shared database grants new tables to anon/authenticated by default. Row security with no policies
-- already refuses them; remove the grants too so the daily view counts are service-only as approved.
REVOKE ALL ON public.bazaar_product_view_days FROM anon, authenticated;