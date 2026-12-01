-- Rollback for Stage 1 tax accounting protection.
-- Puts the two changed calculations back exactly as they were and removes the two added functions.
-- No table or row is touched in either direction.

CREATE OR REPLACE FUNCTION public.compute_platform_available()
 RETURNS TABLE(net_earnings_cents bigint, payouts_pending_cents bigint, payouts_completed_cents bigint, available_cents bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _net bigint;
  _pending bigint;
  _done bigint;
BEGIN
  PERFORM _assert_owner();

  SELECT COALESCE(SUM(amount_cents), 0) INTO _net FROM platform_revenue;
  SELECT COALESCE(SUM(amount_cents), 0) INTO _pending
    FROM platform_payouts WHERE status IN ('requested','processing');
  SELECT COALESCE(SUM(amount_cents), 0) INTO _done
    FROM platform_payouts WHERE status = 'completed';

  net_earnings_cents := _net;
  payouts_pending_cents := _pending;
  payouts_completed_cents := _done;
  available_cents := GREATEST(_net - _pending - _done, 0);
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_revenue_by_period(_bucket text, _since timestamp with time zone DEFAULT NULL::timestamp with time zone, _until timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS TABLE(bucket_start timestamp with time zone, gross_cents bigint, losses_cents bigint, net_cents bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public._assert_owner();
  IF _bucket NOT IN ('day','week','month','year') THEN
    RAISE EXCEPTION 'invalid bucket';
  END IF;
  RETURN QUERY
    SELECT date_trunc(_bucket, pr.created_at),
           COALESCE(SUM(CASE WHEN pr.amount_cents >= 0 THEN pr.amount_cents ELSE 0 END),0)::bigint,
           COALESCE(SUM(CASE WHEN pr.amount_cents < 0 THEN pr.amount_cents ELSE 0 END),0)::bigint,
           COALESCE(SUM(pr.amount_cents),0)::bigint
    FROM public.platform_revenue pr
    WHERE (_since IS NULL OR pr.created_at >= _since)
      AND (_until IS NULL OR pr.created_at < _until)
    GROUP BY 1 ORDER BY 1 ASC;
END;
$function$;

DROP FUNCTION IF EXISTS public.admin_sales_tax_summary(timestamp with time zone, timestamp with time zone);
DROP FUNCTION IF EXISTS public.platform_revenue_kind_is_tax(public.platform_revenue_kind);
