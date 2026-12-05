-- Copied verbatim from the shared database on Dec 5 2026 (read-only, pg_get_functiondef). Not a change.
CREATE OR REPLACE FUNCTION public.bazaar_public_variant_availability(_product_ids uuid[])
 RETURNS TABLE(id uuid, product_id uuid, sku text, options jsonb, price_cents integer, compare_at_cents integer, quantity integer, available boolean, reason text, delivery_min_days integer, delivery_max_days integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT v.id, v.product_id, v.sku, v.options, v.price_cents, v.compare_at_cents,
    CASE WHEN r.reason IS NULL THEN v.quantity ELSE 0 END,
    r.reason IS NULL, r.reason, s.delivery_min_days, s.delivery_max_days
  FROM public.bazaar_product_variants v
  JOIN public.bazaar_products p ON p.id = v.product_id AND p.status = 'published'
  JOIN public.bazaar_stores st ON st.id = p.store_id AND st.status = 'active'
  LEFT JOIN public.bazaar_supplier_product_links l ON l.variant_id = v.id
  LEFT JOIN public.bazaar_suppliers s ON s.id = l.supplier_id
  CROSS JOIN LATERAL (SELECT CASE
    WHEN NOT v.is_active THEN 'unavailable'
    WHEN l.id IS NOT NULL AND (l.sync_status = 'discontinued' OR l.review_status <> 'approved' OR s.is_demo) THEN 'unavailable'
    WHEN l.id IS NOT NULL AND (l.sync_status IN ('unverified','stale') OR l.last_synced_at IS NULL OR l.last_synced_at < now() - make_interval(hours => s.stale_after_hours)) THEN 'unverified'
    WHEN v.quantity <= 0 THEN 'sold_out'
    ELSE NULL END AS reason) r
  WHERE v.product_id = ANY(_product_ids[1:100])
$function$;
