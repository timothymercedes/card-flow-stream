-- Stage 1 — tax accounting protection.
-- Sales tax is money held for tax authorities. It is never platform earnings and never withdrawable.
-- Functions only: no table, column, row, policy or existing grant is changed. Ledger rows stay exactly as they are.

-- One shared definition of "this ledger entry is sales tax", used by every earnings calculation below.
CREATE OR REPLACE FUNCTION public.platform_revenue_kind_is_tax(_kind public.platform_revenue_kind)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT _kind::text IN ('sales_tax_collected', 'sales_tax_refund')
$$;
REVOKE ALL ON FUNCTION public.platform_revenue_kind_is_tax(public.platform_revenue_kind) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_revenue_kind_is_tax(public.platform_revenue_kind) TO authenticated, service_role;

-- Withdrawable platform balance: same result columns as before, sales tax entries no longer counted.
-- request_platform_payout() reads this function, so the withdrawal limit follows automatically.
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

  SELECT COALESCE(SUM(amount_cents), 0) INTO _net
    FROM platform_revenue
    WHERE NOT public.platform_revenue_kind_is_tax(kind);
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

-- Revenue trend: same result columns as before, sales tax entries no longer counted.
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
      AND NOT public.platform_revenue_kind_is_tax(pr.kind)
    GROUP BY 1 ORDER BY 1 ASC;
END;
$function$;

-- New owner-only report: sales tax held, per division, kept apart from earnings.
-- Marketplace / Live / PB Store come from the platform ledger; PB Bazaar comes from its own order
-- tables (test mode only) and never enters the platform ledger or the withdrawable balance.
CREATE OR REPLACE FUNCTION public.admin_sales_tax_summary(_since timestamp with time zone DEFAULT NULL::timestamp with time zone, _until timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS TABLE(division text, environment text, collected_cents bigint, refunded_cents bigint, held_cents bigint, entry_count bigint, all_time_held_cents bigint)
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public._assert_owner();
  RETURN QUERY
    WITH led AS (
      SELECT CASE
               WHEN o.id IS NULL THEN 'unassigned'
               WHEN o.stream_id IS NOT NULL THEN 'live'
               WHEN l.channel = 'pb_store' THEN 'pb_store'
               WHEN l.channel = 'bazaar' THEN 'pb_bazaar'
               ELSE 'marketplace'
             END AS d,
             pr.kind::text AS k,
             pr.amount_cents AS c,
             ((_since IS NULL OR pr.created_at >= _since) AND (_until IS NULL OR pr.created_at < _until)) AS in_period
      FROM public.platform_revenue pr
      LEFT JOIN public.orders o ON o.id = pr.order_id
      LEFT JOIN public.listings l ON l.id = o.listing_id
      WHERE public.platform_revenue_kind_is_tax(pr.kind)
    )
    SELECT led.d, 'production'::text,
           COALESCE(SUM(led.c) FILTER (WHERE led.in_period AND led.k = 'sales_tax_collected'), 0)::bigint,
           COALESCE(-SUM(led.c) FILTER (WHERE led.in_period AND led.k = 'sales_tax_refund'), 0)::bigint,
           COALESCE(SUM(led.c) FILTER (WHERE led.in_period), 0)::bigint,
           COUNT(*) FILTER (WHERE led.in_period)::bigint,
           COALESCE(SUM(led.c), 0)::bigint
    FROM led
    GROUP BY led.d
    UNION ALL
    SELECT 'pb_bazaar'::text, b.environment,
           COALESCE(SUM(b.tax_cents) FILTER (WHERE (_since IS NULL OR b.paid_at >= _since) AND (_until IS NULL OR b.paid_at < _until)), 0)::bigint,
           0::bigint,
           COALESCE(SUM(b.tax_cents) FILTER (WHERE (_since IS NULL OR b.paid_at >= _since) AND (_until IS NULL OR b.paid_at < _until)), 0)::bigint,
           COUNT(*) FILTER (WHERE (_since IS NULL OR b.paid_at >= _since) AND (_until IS NULL OR b.paid_at < _until))::bigint,
           COALESCE(SUM(b.tax_cents), 0)::bigint
    FROM public.bazaar_orders b
    WHERE b.paid_at IS NOT NULL
      AND b.tax_cents > 0
      AND b.status NOT IN ('pending_payment', 'canceled', 'payment_failed', 'expired')
    GROUP BY b.environment
    ORDER BY 1, 2;
END;
$function$;
REVOKE ALL ON FUNCTION public.admin_sales_tax_summary(timestamp with time zone, timestamp with time zone) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_sales_tax_summary(timestamp with time zone, timestamp with time zone) TO authenticated, service_role;
