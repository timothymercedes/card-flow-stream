-- Local Pickup: a merchandise refund lowers the seller's recorded earnings and the commission kept on the order, in step.
-- Applies after pickup-commission-ledger (same step, one added block). Undo: re-apply pickup-commission-ledger/schema.sql.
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
  -- The order's own record follows the refund: the seller earns only on merchandise that stayed sold, and the commission
  -- kept is the share for that merchandise. Whole cents; a full refund leaves both at zero. Repeats change nothing.
  BEGIN
    IF NEW.status = 'paid' AND NEW.merchandise_cents > 0 AND NEW.refunded_merchandise_cents > OLD.refunded_merchandise_cents THEN
      _after := (COALESCE(NEW.commission_cents, 0) * NEW.refunded_merchandise_cents) / NEW.merchandise_cents;
      UPDATE public.orders SET
        commission_amount = GREATEST(0, COALESCE(NEW.commission_cents, 0) - _after) / 100.0,
        seller_payout_amount = GREATEST(0, (NEW.merchandise_cents - NEW.refunded_merchandise_cents) - (COALESCE(NEW.commission_cents, 0) - _after)) / 100.0
      WHERE id = NEW.order_id;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'pickup refund not applied to the order earnings for %: %', NEW.order_id, SQLERRM;
  END;
  RETURN NEW;
END $function$;
