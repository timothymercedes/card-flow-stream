-- CANDIDATE ONLY. No historical lock is changed by installing this part.
CREATE TABLE public.payout_lock_reconciliations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), lock_id uuid NOT NULL UNIQUE,
 order_id uuid NOT NULL, seller_id uuid NOT NULL, amount_cents bigint NOT NULL,
 reason text NOT NULL, released_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.payout_lock_reconciliations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.payout_lock_reconciliations FROM PUBLIC, anon, authenticated;
GRANT SELECT,INSERT ON public.payout_lock_reconciliations TO service_role;
CREATE INDEX ON public.payout_lock_reconciliations(seller_id,created_at DESC);
CREATE INDEX ON public.payout_lock_reconciliations(order_id);
CREATE FUNCTION public.payout_lock_reconciliation_permanent() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Payout reconciliation history is permanent'; END $$;
CREATE TRIGGER payout_lock_reconciliation_permanent BEFORE UPDATE OR DELETE ON public.payout_lock_reconciliations
 FOR EACH ROW EXECUTE FUNCTION public.payout_lock_reconciliation_permanent();
CREATE OR REPLACE FUNCTION public.orders_protect_payouts()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.payment_status = 'paid' AND NEW.status = 'pending' AND NEW.shipping_due_at IS NOT NULL
     AND NEW.shipping_due_at < now() THEN
    PERFORM public.lock_order_funds(NEW.id, 'delivery_unconfirmed', 'past shipping due');
  END IF;
  IF (TG_OP = 'UPDATE') AND COALESCE(OLD.refunded_amount,0) = 0 AND COALESCE(NEW.refunded_amount,0) > 0 THEN
    IF NEW.payment_status IS DISTINCT FROM 'refunded' THEN
      PERFORM public.lock_order_funds(NEW.id, 'refund_pending', 'refund awaiting confirmation');
    END IF;
    PERFORM public.recalc_seller_trust(NEW.seller_id);
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.payment_status = 'refunded' AND OLD.payment_status IS DISTINCT FROM 'refunded' THEN
    WITH released AS (
      UPDATE public.payout_locks SET released_at = now()
      WHERE order_id = NEW.id AND user_id = NEW.seller_id AND reason = 'refund_pending' AND released_at IS NULL
      RETURNING id,order_id,user_id,amount_cents,reason,released_at
    ) INSERT INTO public.payout_lock_reconciliations(lock_id,order_id,seller_id,amount_cents,reason,released_at)
      SELECT id,order_id,user_id,amount_cents,'confirmed_refund_transition',released_at FROM released;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM NEW.status AND NEW.status IN ('delivered','completed','cancelled') THEN
    PERFORM public.release_order_funds(NEW.id, 'delivery_unconfirmed');
    PERFORM public.recalc_seller_trust(NEW.seller_id);
  END IF;
  RETURN NEW;
END $function$;
