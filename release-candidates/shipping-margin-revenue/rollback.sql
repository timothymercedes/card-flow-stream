-- Undo for the Shipping Margin Revenue change. Restores today's withdrawable-balance function exactly.
-- Earnings-ledger entries already written are kept (the ledger is append-only); label cost tables are
-- dropped only when empty, otherwise kept and still private.
DROP TRIGGER IF EXISTS orders_reconcile_shipping_margin ON public.orders;
DROP TRIGGER IF EXISTS shipment_events_strip_label_cost ON public.shipment_events;
ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_no_label_cost_on_order;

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

DROP FUNCTION IF EXISTS public.admin_reconcile_shipping_margins();
DROP FUNCTION IF EXISTS public.my_shipping_shortfalls();
DROP FUNCTION IF EXISTS public.record_shipping_shortfall_recovery(uuid, bigint, text, text);
DROP FUNCTION IF EXISTS public.admin_decide_shipping_shortfall(uuid, bigint, text, text, text, text);
DROP FUNCTION IF EXISTS public.dispute_shipping_shortfall(uuid, text, text);
DROP FUNCTION IF EXISTS public.shipping_shortfall_outstanding_cents();
DROP FUNCTION IF EXISTS public.admin_shipping_revenue_summary(timestamptz, timestamptz);
DROP FUNCTION IF EXISTS public.shipping_margin_on_hold_cents();
DROP FUNCTION IF EXISTS public.orders_reconcile_shipping_margin();
DROP FUNCTION IF EXISTS public.record_label_adjustment(text, bigint, text, uuid, text);
DROP FUNCTION IF EXISTS public.record_label_refund(text, text, text, bigint);
DROP FUNCTION IF EXISTS public.record_label_purchase(uuid, text, bigint, text, text, text, text);
DROP FUNCTION IF EXISTS public.reconcile_order_shipping_margin(uuid, text);
DROP FUNCTION IF EXISTS public.sync_shipping_shortfall_case(uuid, text);
DROP FUNCTION IF EXISTS public.shipping_shortfall_notify(uuid, uuid, text);
DROP FUNCTION IF EXISTS public.order_shipping_position(uuid, text);
DROP FUNCTION IF EXISTS public.order_shipping_division(uuid);
DROP FUNCTION IF EXISTS public.shipment_events_strip_label_cost();
DO $$
DECLARE _has boolean;
BEGIN
  IF to_regclass('public.shipping_label_costs') IS NULL THEN RETURN; END IF;
  EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.shipping_label_costs)' INTO _has;
  IF NOT _has THEN
    EXECUTE 'DROP TABLE IF EXISTS public.shipping_shortfall_events';
    EXECUTE 'DROP TABLE IF EXISTS public.shipping_shortfall_cases';
    EXECUTE 'DROP TABLE public.shipping_label_cost_events';
    EXECUTE 'DROP FUNCTION public.shipping_label_cost_events_append_only()';
    EXECUTE 'DROP TABLE public.shipping_label_costs';
  ELSE
    RAISE NOTICE 'label cost tables hold records and were kept (still owner/admin only)';
  END IF;
END $$;
COMMENT ON COLUMN public.orders.label_cost_cents IS NULL;
COMMENT ON COLUMN public.orders.shipping_margin_cents IS NULL;
