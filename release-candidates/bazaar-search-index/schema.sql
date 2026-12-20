-- PB Bazaar search lookups. REVIEW CANDIDATE: not applied to the live database.
-- Adds three lookups ("indexes") so a search for part of a product name, brand or department no longer reads
-- every product. No table, column, rule, function or record changes; every search returns exactly what it
-- returns today. Safe to run twice.
CREATE INDEX IF NOT EXISTS bazaar_products_title_trgm_idx ON public.bazaar_products USING gin (title public.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS bazaar_products_brand_trgm_idx ON public.bazaar_products USING gin (brand public.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS bazaar_products_department_trgm_idx ON public.bazaar_products USING gin (department public.gin_trgm_ops);

-- The search step. Row rules stop the database from using a search lookup for a visitor's own query (it must
-- check who may see each product before it may look at the words), so the lookups above are only used from
-- this step. It returns product ids only, and only products the caller may already see: the conditions below are
-- the product row rules themselves, evaluated for the caller, so nobody receives an id they could not read.
CREATE OR REPLACE FUNCTION public.bazaar_search_product_ids(_term text, _department text DEFAULT NULL, _limit integer DEFAULT 12, _offset integer DEFAULT 0)
RETURNS SETOF uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $fn$
DECLARE pat text := btrim(coalesce(_term, ''));
BEGIN
  IF pat = '' THEN RETURN; END IF;
  pat := '%' || replace(replace(replace(pat, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  RETURN QUERY
    SELECT p.id FROM public.bazaar_products p
    WHERE p.status = 'published'
      AND (_department IS NULL OR p.department = _department)
      AND (p.title ILIKE pat OR p.brand ILIKE pat OR p.department ILIKE pat)
      AND public.security_catalog_visible(p.store_id, p.status)
      AND (public.bazaar_store_is_active(p.store_id)
        OR public.bazaar_store_role_in(p.store_id, auth.uid(), ARRAY['owner','admin','catalog','fulfillment','viewer'])
        OR public.is_bazaar_admin(auth.uid()))
    ORDER BY p.published_at DESC, p.id
    LIMIT least(greatest(coalesce(_limit, 12), 1), 60) OFFSET greatest(coalesce(_offset, 0), 0);
END $fn$;
REVOKE ALL ON FUNCTION public.bazaar_search_product_ids(text, text, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.bazaar_search_product_ids(text, text, integer, integer) TO anon, authenticated, service_role;
