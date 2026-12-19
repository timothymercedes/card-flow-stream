-- Switch-off. Keeps every order and both columns (records are never removed once real rows exist): only the two
-- new functions go, and the strike count returns to its earlier rule. The app then reports the recovery as not
-- installed and expires nothing; charges proceed exactly as before.
drop function if exists public.expire_unpaid_live_win(uuid, boolean);
drop function if exists public.claim_live_win_payment(uuid, uuid);
CREATE OR REPLACE FUNCTION public.record_unpaid_auction_win(_buyer_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _strikes int; _distinct_streams int; _restricted boolean := false;
BEGIN
  IF _buyer_id IS NULL THEN RETURN jsonb_build_object('ok', false); END IF;
  UPDATE public.profiles SET unpaid_strikes=COALESCE(unpaid_strikes,0)+1 WHERE id=_buyer_id RETURNING unpaid_strikes INTO _strikes;
  SELECT COUNT(DISTINCT stream_id) INTO _distinct_streams FROM public.orders WHERE buyer_id=_buyer_id AND payment_status='failed' AND stream_id IS NOT NULL;
  IF _strikes >= 10 AND _distinct_streams >= 10 THEN
    UPDATE public.profiles SET bid_restricted_until = now() + interval '30 days',
      bid_restricted_reason = 'Auto: 10+ unpaid auction wins across 10+ streams'
     WHERE id=_buyer_id AND (bid_restricted_until IS NULL OR bid_restricted_until < now() + interval '30 days');
    INSERT INTO public.buyer_review_queue (buyer_id, reason, unpaid_strikes) VALUES (_buyer_id, 'auto_unpaid_threshold', _strikes);
    BEGIN
    INSERT INTO public.notifications (user_id, sender_id, type, body, link)
    VALUES (_buyer_id, _buyer_id, 'warning',
      '⛔ Your account is on hold due to repeated unpaid auction wins. Resolve outstanding orders or contact support.', '/orders');
  EXCEPTION WHEN OTHERS THEN NULL; -- a notice never blocks the action
  END;
    _restricted := true;
  END IF;
  RETURN jsonb_build_object('ok', true, 'strikes', _strikes, 'distinct_streams', _distinct_streams, 'restricted', _restricted);
END $function$;

CREATE OR REPLACE FUNCTION public.notify_order_status()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status = 'shipped' THEN
      PERFORM public.notify_user(NEW.buyer_id, 'order_shipped', 'orders',
        'Your order "' || NEW.title || '" shipped' ||
          CASE WHEN NEW.tracking_number IS NOT NULL THEN ' — tracking ' || NEW.tracking_number ELSE '' END,
        '/orders');
    ELSIF NEW.status = 'delivered' THEN
      PERFORM public.notify_user(NEW.buyer_id, 'order_delivered', 'orders',
        'Your order "' || NEW.title || '" was delivered', '/orders');
    ELSIF NEW.status = 'cancelled' THEN
      PERFORM public.notify_user(NEW.buyer_id, 'order_cancelled', 'orders',
        'Your order "' || NEW.title || '" was cancelled', '/orders');
    END IF;
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.auto_unblock_on_order_cancel()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_now_cancelled boolean;
  v_was_cancelled boolean;
  v_remaining_unpaid int;
BEGIN
  -- Treat as "cancelled" if status is cancelled OR payment_status is cancelled/refunded.
  v_now_cancelled := (NEW.status IN ('cancelled','canceled','refunded'))
                  OR (NEW.payment_status IN ('cancelled','canceled','refunded'));
  v_was_cancelled := (OLD.status IN ('cancelled','canceled','refunded'))
                  OR (OLD.payment_status IN ('cancelled','canceled','refunded'));

  IF v_now_cancelled AND NOT v_was_cancelled AND NEW.stream_id IS NOT NULL THEN
    -- Count remaining unpaid/failed orders for this buyer in this stream.
    SELECT COUNT(*) INTO v_remaining_unpaid
    FROM public.orders
    WHERE stream_id = NEW.stream_id
      AND buyer_id = NEW.buyer_id
      AND id <> NEW.id
      AND payment_status IN ('failed','chargeback','awaiting_payment','processing','pending');

    IF v_remaining_unpaid = 0 THEN
      DELETE FROM public.live_bid_blocks
      WHERE stream_id = NEW.stream_id
        AND user_id = NEW.buyer_id;

      -- Notify the buyer that they can resume bidding.
      INSERT INTO public.notifications (user_id, type, body, link)
      VALUES (
        NEW.buyer_id,
        'payment',
        'Your unpaid order was cancelled by the host. You can place bids again.',
        '/live/' || NEW.stream_id::text
      );
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;
