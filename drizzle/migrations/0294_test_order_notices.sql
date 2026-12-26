-- test-order-notices: a test fixture order never sends buyer notices.
-- A fixture is an order whose buyer is its own seller and that belongs to no listing and no show; a genuine purchase
-- is never one (members cannot buy their own items, and every real sale has a listing or a show). Such an order still
-- changes status exactly as before; only the three buyer notices are not written. Adds no table, column or grant.
CREATE OR REPLACE FUNCTION public.notify_order_status()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status
     AND NOT (NEW.buyer_id IS NOT DISTINCT FROM NEW.seller_id AND NEW.listing_id IS NULL AND NEW.stream_id IS NULL) THEN
    IF NEW.status = 'shipped' THEN
      PERFORM public.notify_user(NEW.buyer_id, 'order_shipped', 'orders',
        'Your order "' || NEW.title || '" shipped' ||
          CASE WHEN NEW.tracking_number IS NOT NULL THEN ' — tracking ' || NEW.tracking_number ELSE '' END,
        '/orders');
    ELSIF NEW.status = 'delivered' THEN
      PERFORM public.notify_user(NEW.buyer_id, 'order_delivered', 'orders',
        'Your order "' || NEW.title || '" was delivered', '/orders');
    ELSIF NEW.status = 'cancelled' AND NEW.cancel_reason IS DISTINCT FROM 'unpaid_win_expired' THEN
      PERFORM public.notify_user(NEW.buyer_id, 'order_cancelled', 'orders',
        'Your order "' || NEW.title || '" was cancelled', '/orders');
    END IF;
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.notify_buyer_on_prep_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  msg text;
BEGIN
  IF NEW.prep_status IS DISTINCT FROM OLD.prep_status
     AND NOT (NEW.buyer_id IS NOT DISTINCT FROM NEW.seller_id AND NEW.listing_id IS NULL AND NEW.stream_id IS NULL) THEN
    -- 'ready_for_dropoff' is reached only through PB Smart Scan, which sends the buyer exactly one
    -- "Package prepared" notice per shipment (also for combined orders), so it is not repeated here.
    msg := CASE NEW.prep_status
      WHEN 'packed' THEN 'Your order has been packed: ' || NEW.title
      WHEN 'shipped' THEN 'Your package has been shipped: ' || NEW.title
      ELSE NULL
    END;
    IF msg IS NOT NULL THEN
      INSERT INTO public.notifications(user_id, type, body, link, sender_id)
        VALUES (NEW.buyer_id, 'order_' || NEW.prep_status, msg, '/orders', NEW.seller_id);
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.reconcile_stale_payments()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _flagged integer := 0; _r record;
BEGIN
  WITH stale AS (
    UPDATE public.orders SET payment_status='failed'
     WHERE payment_status='awaiting_payment' AND created_at < now() - interval '24 hours' AND paid_at IS NULL
    RETURNING id, buyer_id, title, stream_id)
  SELECT count(*) INTO _flagged FROM stale;
  FOR _r IN
    SELECT id, buyer_id, title, stream_id FROM public.orders
     WHERE payment_status='failed' AND created_at < now() - interval '24 hours' AND paid_at IS NULL
       AND NOT (orders.buyer_id IS NOT DISTINCT FROM orders.seller_id AND orders.listing_id IS NULL AND orders.stream_id IS NULL)
       AND NOT EXISTS (SELECT 1 FROM public.notifications n WHERE n.user_id=orders.buyer_id AND n.link='/orders' AND n.type='payment_failed' AND n.body LIKE '%' || orders.title || '%')
  LOOP
    INSERT INTO public.notifications (user_id, sender_id, type, body, link)
    VALUES (_r.buyer_id, _r.buyer_id, 'payment_failed',
      '⚠️ Your order "' || _r.title || '" expired due to non-payment. Tap to retry.', '/orders');
    IF _r.stream_id IS NOT NULL THEN PERFORM public.record_unpaid_auction_win(_r.buyer_id); END IF;
  END LOOP;
  RETURN COALESCE(_flagged, 0);
END $function$;
