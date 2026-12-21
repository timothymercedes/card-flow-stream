-- PB Bazaar product-view popularity. REVIEW CANDIDATE: not applied to the shared database.
-- Stores only product id, UTC day and view count. No visitor/account/device/IP identifiers.
CREATE TABLE public.bazaar_product_view_days (
  product_id uuid NOT NULL REFERENCES public.bazaar_products(id) ON DELETE CASCADE,
  view_date date NOT NULL DEFAULT CURRENT_DATE,
  views bigint NOT NULL DEFAULT 0 CHECK (views >= 0),
  PRIMARY KEY (product_id, view_date)
);
GRANT ALL ON public.bazaar_product_view_days TO service_role;
ALTER TABLE public.bazaar_product_view_days ENABLE ROW LEVEL SECURITY;
-- Internal aggregate only: no anon/authenticated table grants or row policies.
CREATE INDEX bazaar_product_view_days_date_product_idx ON public.bazaar_product_view_days (view_date, product_id);

-- The public page can record a view only for a published product in an active store. The function returns
-- no count or private data. The atomic upsert makes simultaneous views safe and repeated page loads additive.
CREATE OR REPLACE FUNCTION public.record_bazaar_product_view(_product_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF _product_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.bazaar_products p
    WHERE p.id = _product_id AND p.status = 'published' AND public.bazaar_store_is_active(p.store_id)
  ) THEN RETURN false; END IF;
  INSERT INTO public.bazaar_product_view_days (product_id, view_date, views)
  VALUES (_product_id, CURRENT_DATE, 1)
  ON CONFLICT (product_id, view_date)
  DO UPDATE SET views = public.bazaar_product_view_days.views + 1;
  RETURN true;
END
$fn$;
REVOKE ALL ON FUNCTION public.record_bazaar_product_view(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_bazaar_product_view(uuid) TO anon, authenticated, service_role;

-- One bounded database aggregate avoids the Data API row cap. Orders/unpaid checkout lines rank first;
-- view totals rank second, then product id gives a stable order. Only this supplier's published products
-- in active stores are eligible. Service-only because order activity is not public.
CREATE OR REPLACE FUNCTION public.bazaar_popular_product_ids(_supplier_id uuid, _days integer DEFAULT 30, _limit integer DEFAULT 200)
RETURNS TABLE (product_id uuid, order_units bigint, view_count bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  WITH prefs AS (
    SELECT least(greatest(coalesce(_days, 30), 1), 30) AS days,
           least(greatest(coalesce(_limit, 200), 1), 200) AS lim
  ), eligible AS (
    SELECT DISTINCT l.product_id
    FROM public.bazaar_supplier_product_links l
    JOIN public.bazaar_products p ON p.id = l.product_id
    WHERE l.supplier_id = _supplier_id AND l.review_status = 'approved'
      AND p.status = 'published' AND public.bazaar_store_is_active(p.store_id)
  ), order_totals AS (
    SELECT oi.product_id, sum(greatest(coalesce(oi.quantity, 1), 1))::bigint AS order_units
    FROM public.bazaar_order_items oi CROSS JOIN prefs
    WHERE oi.product_id IS NOT NULL
      AND oi.created_at >= now() - make_interval(days => prefs.days)
    GROUP BY oi.product_id
  ), view_totals AS (
    SELECT v.product_id, sum(v.views)::bigint AS view_count
    FROM public.bazaar_product_view_days v CROSS JOIN prefs
    WHERE v.view_date >= CURRENT_DATE - (prefs.days - 1)
    GROUP BY v.product_id
  )
  SELECT e.product_id, coalesce(o.order_units, 0)::bigint AS order_units,
         coalesce(v.view_count, 0)::bigint AS view_count
  FROM eligible e
  LEFT JOIN order_totals o ON o.product_id = e.product_id
  LEFT JOIN view_totals v ON v.product_id = e.product_id
  WHERE o.product_id IS NOT NULL OR v.product_id IS NOT NULL
  ORDER BY order_units DESC, view_count DESC, e.product_id
  LIMIT (SELECT lim FROM prefs)
$fn$;
REVOKE ALL ON FUNCTION public.bazaar_popular_product_ids(uuid, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.bazaar_popular_product_ids(uuid, integer, integer) TO service_role;
