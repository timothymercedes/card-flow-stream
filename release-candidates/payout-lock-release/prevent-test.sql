-- The live steps that place locks, copied from production (trust recalculation stubbed).
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS seller_payout_amount numeric, ADD COLUMN IF NOT EXISTS commission_rate numeric, ADD COLUMN IF NOT EXISTS shipping_due_at timestamptz;
CREATE OR REPLACE FUNCTION public.recalc_seller_trust(_u uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE OR REPLACE FUNCTION public.lock_order_funds(_order_id uuid, _reason text, _notes text DEFAULT NULL) RETURNS public.payout_locks LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _o public.orders; _row public.payout_locks;
BEGIN
  SELECT * INTO _o FROM public.orders WHERE id = _order_id;
  SELECT * INTO _row FROM public.payout_locks WHERE order_id = _order_id AND reason = _reason AND released_at IS NULL LIMIT 1;
  IF FOUND THEN RETURN _row; END IF;
  INSERT INTO public.payout_locks (order_id, user_id, amount_cents, reason, notes) VALUES (_order_id, _o.seller_id, 950, _reason, _notes) RETURNING * INTO _row;
  RETURN _row;
END $$;
CREATE OR REPLACE FUNCTION public.orders_protect_payouts() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF (TG_OP = 'UPDATE') AND COALESCE(OLD.refunded_amount,0) = 0 AND COALESCE(NEW.refunded_amount,0) > 0 THEN
    PERFORM public.lock_order_funds(NEW.id, 'refund_pending', 'refund issued');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_orders_protect_payouts AFTER UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.orders_protect_payouts();
CREATE FUNCTION public.openlocks(_n int, _reason text DEFAULT NULL) RETURNS int LANGUAGE sql AS $$
  SELECT count(*)::int FROM payout_locks l JOIN orders o ON o.id = l.order_id WHERE o.order_number = 'TEST-'||_n AND l.released_at IS NULL AND (_reason IS NULL OR l.reason = _reason) $$;
SELECT mk(41,1,2,'paid','delivered',NULL); SELECT mk(42,1,2,'paid','delivered',NULL); SELECT mk(43,1,2,'paid','delivered',NULL); SELECT mk(44,1,2,'paid','pending',NULL); SELECT mk(45,1,2,'paid','delivered',NULL);
-- 41: full refund confirmed in one save.
UPDATE orders SET refunded_amount = 10, payment_status = 'refunded' WHERE order_number = 'TEST-41';
SELECT ok('a full refund confirmed in one save leaves no open lock', openlocks(41) = 0 AND (SELECT count(*) FROM payout_locks l JOIN orders o ON o.id=l.order_id WHERE o.order_number='TEST-41' AND l.released_at IS NOT NULL) = 1);
-- 42: refund recorded first, confirmed later.
UPDATE orders SET refunded_amount = 10 WHERE order_number = 'TEST-42';
SELECT ok('a refund still in progress keeps its lock', openlocks(42,'refund_pending') = 1);
UPDATE orders SET payment_status = 'refunded' WHERE order_number = 'TEST-42';
SELECT ok('the lock closes when the refund is confirmed', openlocks(42) = 0);
UPDATE orders SET status = 'cancelled' WHERE order_number = 'TEST-42';
SELECT ok('a later save of a refunded order creates no new lock', openlocks(42) = 0 AND (SELECT count(*) FROM payout_locks l JOIN orders o ON o.id=l.order_id WHERE o.order_number='TEST-42') = 1);
-- 43: partial refund keeps its lock.
UPDATE orders SET refunded_amount = 3 WHERE order_number = 'TEST-43';
SELECT ok('a partial refund on a paid order keeps its lock', openlocks(43,'refund_pending') = 1);
-- 44: dispute and chargeback locks are never closed by a refund.
INSERT INTO payout_locks(order_id,user_id,amount_cents,reason) SELECT id, seller_id, 950, r FROM orders, unnest(ARRAY['dispute','chargeback','fraud_review','admin_hold']) r WHERE order_number='TEST-44';
UPDATE orders SET refunded_amount = 10, payment_status = 'refunded' WHERE order_number = 'TEST-44';
SELECT ok('dispute, chargeback, fraud-review and staff-hold locks stay open after a refund', openlocks(44) = 4 AND openlocks(44,'refund_pending') = 0);
-- 45: removed order.
UPDATE orders SET refunded_amount = 3 WHERE order_number = 'TEST-45';
DELETE FROM orders WHERE order_number = 'TEST-45';
SELECT ok('removing an order leaves no open lock behind', (SELECT count(*) FROM payout_locks l WHERE l.released_at IS NULL AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.id = l.order_id) AND l.amount_cents = 950) = 0);
SELECT ok('the earlier lock on a paid, unrefunded order is untouched', lockopen(32));
