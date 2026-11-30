CREATE OR REPLACE FUNCTION public.admin_revenue_summary(_since timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS TABLE(kind platform_revenue_kind, total_cents bigint, count bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.has_role(auth.uid(), 'owner') THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  RETURN QUERY
    SELECT pr.kind, COALESCE(SUM(pr.amount_cents),0)::BIGINT, COUNT(*)::BIGINT
    FROM public.platform_revenue pr
    WHERE _since IS NULL OR pr.created_at >= _since
    GROUP BY pr.kind
    ORDER BY pr.kind;
END $function$;

CREATE OR REPLACE FUNCTION public.admin_list_platform_revenue(_limit integer DEFAULT 100, _offset integer DEFAULT 0, _kind platform_revenue_kind DEFAULT NULL::platform_revenue_kind)
 RETURNS SETOF platform_revenue
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.has_role(auth.uid(), 'owner') THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  RETURN QUERY
    SELECT * FROM public.platform_revenue
    WHERE _kind IS NULL OR kind = _kind
    ORDER BY created_at DESC
    LIMIT GREATEST(1, LEAST(_limit, 500))
    OFFSET GREATEST(0, _offset);
END $function$;

DROP POLICY IF EXISTS "Admin/owner read platform revenue" ON public.platform_revenue;
CREATE POLICY "Owner read platform revenue" ON public.platform_revenue
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'owner'));