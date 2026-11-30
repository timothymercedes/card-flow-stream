CREATE OR REPLACE FUNCTION public.queue_buy_now_reserve(_item uuid, _buyer uuid, _ship_name text DEFAULT '', _hold_minutes int DEFAULT 30)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE q public.auction_queue%ROWTYPE; price numeric; new_order uuid;
BEGIN
  SELECT * INTO q FROM public.auction_queue WHERE id = _item FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Item not found'; END IF;
  IF q.sold_to IS NOT NULL OR q.status = 'sold' THEN RAISE EXCEPTION 'Item already sold'; END IF;
  IF q.host_id = _buyer THEN RAISE EXCEPTION 'You can''t buy your own item'; END IF;
  price := coalesce(q.buy_now_price, q.snipe_price, 0);
  IF price <= 0 THEN RAISE EXCEPTION 'This item has no Buy Now price'; END IF;
  IF q.reserved_order_id IS NOT NULL AND q.reserved_until > now() THEN
    IF q.reserved_by = _buyer THEN RETURN q.reserved_order_id; END IF;
    RAISE EXCEPTION 'Another buyer is paying for this item right now';
  END IF;
  IF q.reserved_order_id IS NOT NULL THEN
    UPDATE public.orders SET payment_status = 'cancelled', status = 'cancelled'
      WHERE id = q.reserved_order_id AND payment_status = 'awaiting_payment';
  END IF;
  -- Retry after failure/expiry: reuse the buyer's unpaid order for this same item.
  SELECT id INTO new_order FROM public.orders
    WHERE buyer_id = _buyer AND seller_id = q.host_id AND stream_id IS NOT DISTINCT FROM q.stream_id
      AND amount = price AND title IS NOT DISTINCT FROM q.title
      AND payment_status IN ('failed','payment_failed','cancelled','awaiting_payment')
    ORDER BY created_at DESC LIMIT 1;
  IF new_order IS NOT NULL THEN
    UPDATE public.orders SET payment_status = 'awaiting_payment', status = 'pending' WHERE id = new_order;
  ELSE
    INSERT INTO public.orders(buyer_id, seller_id, title, amount, quantity, item_image_url, stream_id,
      payment_status, status, ship_address, ship_city, ship_zip, ship_name, ship_country)
    VALUES (_buyer, q.host_id, q.title, price, 1, q.image_url, q.stream_id,
      'awaiting_payment', 'pending', '', '', '', coalesce(_ship_name,''), 'US')
    RETURNING id INTO new_order;
  END IF;
  UPDATE public.auction_queue SET reserved_by = _buyer, reserved_order_id = new_order,
    reserved_until = now() + make_interval(mins => greatest(5, least(_hold_minutes, 120)))
    WHERE id = _item;
  RETURN new_order;
END
$fn$;
REVOKE ALL ON FUNCTION public.queue_buy_now_reserve(uuid,uuid,text,int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.queue_buy_now_reserve(uuid,uuid,text,int) TO service_role;