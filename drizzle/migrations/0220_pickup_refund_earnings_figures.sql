-- Local Pickup refunds and seller earnings. The order keeps its original figures (item = commission + seller earnings is a
-- standing rule for every paid order), and a refunded order is already left out of the withdrawable balance. What was
-- missing is the figure after refunds: the seller's receipt and the Owner's pickup summary now show the commission kept
-- and the seller's earnings for the merchandise that stayed sold, in whole cents, matching the company ledger entries.
-- Replaces the earlier draft of this step, which tried to rewrite the order and was refused by that standing rule.
CREATE OR REPLACE FUNCTION public.pickup_commission_kept_cents(_commission bigint, _merch bigint, _refunded bigint) RETURNS bigint
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE WHEN COALESCE(_merch, 0) <= 0 THEN 0 ELSE GREATEST(0, COALESCE(_commission, 0) - (COALESCE(_commission, 0) * LEAST(COALESCE(_refunded, 0), _merch)) / _merch) END
$$;
CREATE OR REPLACE FUNCTION public.pickup_seller_net_cents(_commission bigint, _merch bigint, _refunded bigint) RETURNS bigint
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT GREATEST(0, (COALESCE(_merch, 0) - LEAST(COALESCE(_refunded, 0), COALESCE(_merch, 0))) - public.pickup_commission_kept_cents(_commission, _merch, _refunded))
$$;
REVOKE ALL ON FUNCTION public.pickup_commission_kept_cents(bigint, bigint, bigint), public.pickup_seller_net_cents(bigint, bigint, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_commission_kept_cents(bigint, bigint, bigint), public.pickup_seller_net_cents(bigint, bigint, bigint) TO service_role;

CREATE OR REPLACE FUNCTION public.pickup_commission_ledger()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _before bigint; _after bigint; _delta bigint;
BEGIN
  IF NEW.environment IS DISTINCT FROM 'live'
     AND NOT COALESCE((SELECT record_test_payments FROM public.test_ledger_settings LIMIT 1), false) THEN
    RETURN NEW;
  END IF;
  BEGIN
    IF NEW.status = 'paid' AND OLD.status IS DISTINCT FROM 'paid' AND COALESCE(NEW.commission_cents, 0) > 0 THEN
      INSERT INTO public.platform_revenue(kind, amount_cents, seller_id, buyer_id, order_id, stripe_payment_intent_id, stripe_event_id, notes, meta)
      VALUES ('marketplace_commission', NEW.commission_cents, NEW.seller_id, NEW.buyer_id, NEW.order_id, NEW.payment_reference,
              'pickup-commission:' || NEW.order_id::text, 'Local Pickup seller commission',
              jsonb_build_object('source', 'local_pickup', 'environment', NEW.environment, 'merchandise_cents', NEW.merchandise_cents))
      ON CONFLICT (stripe_event_id) DO NOTHING;
    END IF;
    IF NEW.status = 'paid' AND COALESCE(NEW.commission_cents, 0) > 0 AND NEW.merchandise_cents > 0
       AND NEW.refunded_merchandise_cents > OLD.refunded_merchandise_cents THEN
      -- Cumulative share of the commission that belongs to refunded merchandise, in whole cents; the last cent goes with the last refund.
      _before := (NEW.commission_cents * OLD.refunded_merchandise_cents) / NEW.merchandise_cents;
      _after  := (NEW.commission_cents * NEW.refunded_merchandise_cents) / NEW.merchandise_cents;
      _delta := _after - _before;
      IF _delta > 0 THEN
        INSERT INTO public.platform_revenue(kind, amount_cents, seller_id, buyer_id, order_id, stripe_payment_intent_id, stripe_event_id, notes, meta)
        VALUES ('refund_loss', -_delta, NEW.seller_id, NEW.buyer_id, NEW.order_id, NEW.payment_reference,
                'pickup-commission-refund:' || NEW.order_id::text || ':' || NEW.refunded_merchandise_cents::text,
                'Local Pickup commission returned with refunded merchandise',
                jsonb_build_object('source', 'local_pickup', 'environment', NEW.environment, 'refunded_merchandise_cents', NEW.refunded_merchandise_cents))
        ON CONFLICT (stripe_event_id) DO NOTHING;
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'pickup commission ledger entry not written for order %: %', NEW.order_id, SQLERRM;
  END;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.pickup_checkout_receipt(_order_id uuid, _user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE c public.pickup_checkouts%ROWTYPE; _title text; _base jsonb;
BEGIN
  SELECT * INTO c FROM public.pickup_checkouts WHERE order_id = _order_id;
  IF NOT FOUND OR _user IS NULL OR _user NOT IN (c.buyer_id, c.seller_id) THEN RAISE EXCEPTION 'order not found'; END IF;
  SELECT title INTO _title FROM public.orders WHERE id = _order_id;
  _base := jsonb_build_object('order_id', c.order_id, 'title', _title, 'status', c.status, 'role', CASE WHEN _user = c.buyer_id THEN 'buyer' ELSE 'seller' END,
    'test', c.environment = 'sandbox', 'merchandise_cents', c.merchandise_cents, 'paid_at', c.paid_at, 'created_at', c.created_at, 'refunded_merchandise_cents', c.refunded_merchandise_cents);
  -- The seller sees their own side: commission and what they earn. Never the buyer's fee, tax or card-processing lines.
  IF _user = c.seller_id THEN RETURN _base || jsonb_build_object('commission_cents', c.commission_cents, 'seller_payout_cents', c.seller_payout_cents,
      'commission_kept_cents', public.pickup_commission_kept_cents(c.commission_cents, c.merchandise_cents, c.refunded_merchandise_cents),
      'seller_earnings_after_refunds_cents', public.pickup_seller_net_cents(c.commission_cents, c.merchandise_cents, c.refunded_merchandise_cents)); END IF;
  RETURN _base || jsonb_build_object('protection_fee_cents', c.protection_fee_cents, 'tax_cents', c.tax_cents, 'processing_fee_cents', c.processing_fee_cents, 'refunded_processing_cents', c.refunded_processing_cents, 'shipping_cents', 0, 'credit_applied_cents', c.credit_applied_cents, 'restored_credit_cents', c.restored_credit_cents, 'total_cents', c.total_cents,
    'tax_jurisdiction', c.tax_jurisdiction, 'refunded_fee_cents', c.refunded_fee_cents, 'refunded_tax_cents', c.refunded_tax_cents,
    'refunded_total_cents', c.refunded_merchandise_cents + c.refunded_fee_cents + c.refunded_tax_cents + c.refunded_processing_cents, 'closed_reason', c.closed_reason, 'expires_at', c.expires_at,
    'refunds', COALESCE((SELECT jsonb_agg(jsonb_build_object('at', r.created_at, 'cents', r.merchandise_cents + r.fee_cents + r.tax_cents + r.processing_cents, 'reason', r.reason) ORDER BY r.created_at) FROM public.pickup_checkout_refunds r WHERE r.order_id = _order_id), '[]'::jsonb));
END $function$;

CREATE OR REPLACE FUNCTION public.pickup_sales_summary()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(jsonb_object_agg(environment, x), '{}'::jsonb) FROM (
    SELECT environment, jsonb_build_object('orders', count(*), 'merchandise_cents', sum(merchandise_cents), 'refunded_merchandise_cents', sum(refunded_merchandise_cents),
      'commission_cents', sum(commission_cents), 'seller_earnings_cents', sum(seller_payout_cents),
      'commission_kept_cents', sum(public.pickup_commission_kept_cents(commission_cents, merchandise_cents, refunded_merchandise_cents)),
      'seller_earnings_after_refunds_cents', sum(public.pickup_seller_net_cents(commission_cents, merchandise_cents, refunded_merchandise_cents)), 'processing_fee_cents', sum(processing_fee_cents),
      'refunded_processing_cents', sum(refunded_processing_cents), 'protection_fee_cents', sum(protection_fee_cents), 'refunded_fee_cents', sum(refunded_fee_cents),
      'credit_applied_cents', sum(credit_applied_cents), 'restored_credit_cents', sum(restored_credit_cents), 'card_cents', sum(total_cents)) x
    FROM public.pickup_checkouts WHERE status = 'paid' GROUP BY environment) t $function$;
