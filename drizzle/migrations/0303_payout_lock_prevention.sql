-- Keeps stale refund locks from appearing again. When an order's refund is confirmed in full (payment_status becomes
-- 'refunded'), its refund_pending lock is closed in the same save; when an order row is removed, its open locks close.
-- Dispute, chargeback, fraud-review and staff-hold locks are never closed here. Moves no money and changes no order.
CREATE FUNCTION public.orders_release_settled_locks() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    UPDATE public.payout_locks SET released_at = now() WHERE order_id = OLD.id AND released_at IS NULL;
    RETURN OLD;
  END IF;
  IF NEW.payment_status = 'refunded' THEN
    UPDATE public.payout_locks SET released_at = now()
     WHERE order_id = NEW.id AND reason = 'refund_pending' AND released_at IS NULL;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.orders_release_settled_locks() FROM PUBLIC, anon, authenticated;
-- Named to run after trg_orders_protect_payouts, which is the step that places the refund lock.
CREATE TRIGGER zz_orders_release_settled_locks AFTER UPDATE OF payment_status, refunded_amount OR DELETE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.orders_release_settled_locks();
