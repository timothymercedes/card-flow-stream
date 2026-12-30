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

  -- Owner rule, Dec 30 2026: sales tax and shipping money are protected and never withdrawable as earnings.
  SELECT COALESCE(SUM(amount_cents), 0) INTO _net
    FROM platform_revenue
    WHERE NOT public.platform_revenue_kind_is_tax(kind)
      AND kind <> 'shipping_margin';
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

REVOKE EXECUTE ON FUNCTION public.request_platform_payout(bigint, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_platform_payout(bigint, text, text) TO authenticated, service_role;