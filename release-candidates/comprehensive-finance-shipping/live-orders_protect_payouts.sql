CREATE OR REPLACE FUNCTION public.orders_protect_payouts()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- Lock if delivery still unconfirmed past shipping_due_at
  IF NEW.payment_status = 'paid' AND NEW.status = 'pending' AND NEW.shipping_due_at IS NOT NULL
     AND NEW.shipping_due_at < now() THEN
    PERFORM public.lock_order_funds(NEW.id, 'delivery_unconfirmed', 'past shipping due');
  END IF;

  -- Refund => lock until reconciled, recalc trust
  IF (TG_OP = 'UPDATE') AND COALESCE(OLD.refunded_amount,0) = 0 AND COALESCE(NEW.refunded_amount,0) > 0 THEN
    PERFORM public.lock_order_funds(NEW.id, 'refund_pending', 'refund issued');
    PERFORM public.recalc_seller_trust(NEW.seller_id);
  END IF;

  -- Delivered => release any delivery_unconfirmed locks + recalc
  IF (TG_OP = 'UPDATE') AND OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'delivered' THEN
    PERFORM public.release_order_funds(NEW.id, 'delivery_unconfirmed');
    PERFORM public.recalc_seller_trust(NEW.seller_id);
  END IF;

  -- Cancelled => release locks + recalc
  IF (TG_OP = 'UPDATE') AND OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'cancelled' THEN
    PERFORM public.release_order_funds(NEW.id);
    PERFORM public.recalc_seller_trust(NEW.seller_id);
  END IF;

  RETURN NEW;
END $function$;
