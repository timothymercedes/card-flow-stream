-- The Tax Center progress step exactly as it is live today (migration 0256). rollback.sql restores it; run.sh checks it against live-hashes.txt.
CREATE OR REPLACE FUNCTION public.owner_tax_nexus_progress() RETURNS TABLE (
  code text, name text, status text, sales_cents bigint, transactions bigint, tax_collected_cents bigint,
  nexus_sales_cents bigint, nexus_transactions integer, pct_of_threshold integer, alert text
) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'owner'::public.app_role) THEN RAISE EXCEPTION 'Only the Owner can read tax figures'; END IF;
  RETURN QUERY
  WITH s AS (
    SELECT r.code AS c, coalesce(sum(round(o.amount * 100)), 0)::bigint AS sales, count(o.id)::bigint AS n, coalesce(sum(o.tax_cents), 0)::bigint AS tax
    FROM public.tax_state_register r
    LEFT JOIN public.orders o ON o.payment_status = 'paid' AND o.paid_at >= now() - interval '12 months'
      AND upper(btrim(coalesce(o.ship_country, 'US'))) IN ('US', 'USA', '')
      AND upper(btrim(o.ship_state)) IN (r.code, upper(r.name))
    GROUP BY r.code
  ), p AS (
    SELECT r.*, s.sales, s.n, s.tax,
      greatest(CASE WHEN r.nexus_sales_cents IS NULL THEN NULL ELSE floor(s.sales * 100.0 / r.nexus_sales_cents) END,
               CASE WHEN r.nexus_transactions IS NULL THEN NULL ELSE floor(s.n * 100.0 / r.nexus_transactions) END)::integer AS pct
    FROM public.tax_state_register r JOIN s ON s.c = r.code
  )
  SELECT p.code, p.name, p.status, p.sales, p.n, p.tax, p.nexus_sales_cents, p.nexus_transactions, p.pct,
    CASE WHEN p.status IN ('registered', 'no_sales_tax') THEN 'none'
         WHEN p.pct IS NULL THEN 'threshold_not_set'
         WHEN p.pct >= 100 THEN 'reached'
         WHEN p.pct >= p.warn_at_pct THEN 'approaching' ELSE 'none' END
  FROM p ORDER BY p.code;
END $$;
