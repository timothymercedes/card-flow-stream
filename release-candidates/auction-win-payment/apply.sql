-- RELEASE CANDIDATE — NOT APPLIED. Needs the Owner's approval (shared live database).
-- Consolidated production fixes, Dec 18 2026, sections 1 and 5.
--
-- A. finalize_auction_round: same settlement, order, receipt, audit and return value as today. Only wording and
--    one notice type change:
--      * the seller gets "Awaiting payment … not a sale yet" (type payment_pending) instead of "Sold" before payment;
--        the real "Paid" notice is written by the server when the payment is confirmed (notifySellersOfPaidSales);
--      * the winner's notice and message point to Payment Required / the show, never the cart, and never say "Bid #N";
--      * an unnamed round is recorded as "<show> · Item N".
-- B. Buyers can no longer delete an unpaid auction win (a win is a purchase commitment). Unpaid Marketplace orders
--    stay removable exactly as today.
--
-- No rows are changed, no money moves, no order is touched (PB-001079 and PB-001080 keep every field).
BEGIN;

CREATE OR REPLACE FUNCTION public.finalize_auction_round(_stream_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _s public.live_streams%ROWTYPE;
  _caller uuid := auth.uid();
  _winner_id uuid;
  _winning_bid numeric;
  _winner_username text;
  _seller_username text;
  _label text;
  _item_name text;
  _next_round int;
  _existing_order uuid;
  _order_id uuid;
  _ship numeric := 0;
  _ship_for_this numeric := 0;
  _cap numeric;
  _p record;
  _cname text;
  _dup record;
BEGIN
  SELECT * INTO _s FROM public.live_streams WHERE id = _stream_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Stream not found';
  END IF;

  IF _s.mode = 'show_off' OR _s.stream_type = 'show_off' THEN
    RAISE EXCEPTION 'Flex streams are social-only and cannot finalize auctions';
  END IF;
  IF _s.status IS DISTINCT FROM 'live' THEN
    RAISE EXCEPTION 'Only a live auction can be finalized';
  END IF;
  IF _s.ends_at IS NULL OR _s.ends_at > now() THEN
    RAISE EXCEPTION 'Auction timer has not expired';
  END IF;

  IF NOT (_caller = _s.seller_id OR _caller = _s.current_bidder_id OR public.has_role(_caller, 'admin') OR public.has_role(_caller, 'owner')) THEN
    RAISE EXCEPTION 'Only the seller, winning bidder, or admin can finalize';
  END IF;

  _winner_id := _s.current_bidder_id;
  _winning_bid := COALESCE(_s.current_bid, 0);
  _item_name := COALESCE(NULLIF(_s.current_item, ''), _s.title, 'Live auction item');
  IF _item_name ~* '^\s*Bid\s*#\s*\d+\s*$' THEN
    _item_name := COALESCE(NULLIF(btrim(_s.title), ''), 'Live auction') || ' · Item ' || (COALESCE(_s.round_number, 0) + 1);
  END IF;
  _label := _item_name;
  _next_round := COALESCE(_s.round_number, 0) + 1;

  IF _s.winner_id IS NOT NULL
     AND _s.winner_id = _winner_id
     AND COALESCE(_s.winning_bid, 0) = _winning_bid THEN
    -- FIX 3: the settled round is the one just before the current round number.
    SELECT id INTO _existing_order FROM public.orders
      WHERE stream_id = _stream_id AND auction_round = _s.round_number AND buyer_id = _winner_id
      LIMIT 1;
    IF _existing_order IS NULL THEN  -- rounds settled before per-round order keys existed
      SELECT id INTO _existing_order FROM public.orders
        WHERE stream_id = _stream_id AND buyer_id = _winner_id AND auction_round IS NULL
        ORDER BY created_at DESC LIMIT 1;
    END IF;
    RETURN jsonb_build_object('ok', true, 'already_finalized', true, 'order_id', _existing_order);
  END IF;

  IF _winner_id IS NULL THEN
    UPDATE public.live_streams SET ends_at = NULL, round_number = _next_round WHERE id = _stream_id;
    INSERT INTO public.audit_logs (actor_id, action, target_type, target_id, meta)
      VALUES (_caller, 'auction_no_winner', 'live_stream', _stream_id,
              jsonb_build_object('round', _next_round));
    RETURN jsonb_build_object('ok', true, 'no_winner', true, 'round_number', _next_round);
  END IF;

  SELECT username INTO _winner_username FROM public.profiles WHERE id = _winner_id;
  SELECT username INTO _seller_username FROM public.profiles WHERE id = _s.seller_id;

  SELECT shipping_cap INTO _cap FROM public.profiles WHERE id = _s.seller_id;
  _ship := COALESCE(_s.shipping_price, 0);
  _ship_for_this := CASE WHEN _cap IS NULL THEN _ship ELSE GREATEST(0, LEAST(_ship, _cap)) END;

  SELECT p.full_name, p.address_line1, p.address_city, p.address_state, p.address_zip, p.address_country
    INTO _p FROM public.profiles p WHERE p.id = _winner_id;

  INSERT INTO public.receipts (stream_id, buyer_id, seller_id, item_name, item_image_url, amount)
    VALUES (_stream_id, _winner_id, _s.seller_id, _label, _s.item_image_url, _winning_bid);

  BEGIN
    INSERT INTO public.orders (
      buyer_id, seller_id, title, description, amount, shipping_amount, item_image_url,
      stream_id, auction_round, condition, status, payment_status,
      ship_name, ship_address, ship_city, ship_state, ship_zip, ship_country
    ) VALUES (
      _winner_id, _s.seller_id, _label, _s.item_description,
      _winning_bid + _ship_for_this, _ship_for_this, _s.item_image_url, _stream_id,
      _next_round, _s.current_condition, 'pending', 'awaiting_payment',
      COALESCE(_p.full_name, _winner_username), COALESCE(_p.address_line1, ''),
      COALESCE(_p.address_city, ''), COALESCE(_p.address_state, ''),
      COALESCE(_p.address_zip, ''), COALESCE(_p.address_country, 'US')
    ) RETURNING id INTO _order_id;
  EXCEPTION WHEN unique_violation THEN
    -- FIX 3: one order per show round. Only a repeat of THIS round for THIS winner is
    -- treated as "already created"; any other collision stops settlement loudly
    -- instead of silently dropping a buyer's order.
    GET STACKED DIAGNOSTICS _cname = CONSTRAINT_NAME;
    IF _cname IS DISTINCT FROM 'uq_orders_stream_auction_round' THEN
      RAISE;
    END IF;
    SELECT id, buyer_id INTO _dup FROM public.orders
      WHERE stream_id = _stream_id AND auction_round = _next_round;
    IF _dup.id IS NULL OR _dup.buyer_id IS DISTINCT FROM _winner_id THEN
      RAISE EXCEPTION 'Round % of this show already has an order for a different buyer; settlement stopped for staff review', _next_round;
    END IF;
    _order_id := _dup.id;
  END;

  UPDATE public.live_streams SET
    winner_id = _winner_id,
    winning_bid = _winning_bid,
    winner_username = _winner_username,
    round_number = _next_round
  WHERE id = _stream_id;

  INSERT INTO public.notifications (user_id, sender_id, type, body, link)
    VALUES (_winner_id, _winner_id, 'won',
      '🎉 You won "' || _item_name ||
      '" for $' || _winning_bid || '. Your saved card is charged automatically; if it does not go through, pay under Payment Required.', '/orders?tab=payment');

  INSERT INTO public.notifications (user_id, sender_id, type, body, link)
    VALUES (_s.seller_id, _s.seller_id, 'payment_pending',
      '⏳ Awaiting payment: "' || _item_name || '" won by @' || COALESCE(_winner_username,'buyer') ||
      ' for $' || _winning_bid || '. Not a sale yet — do not ship until you get the paid-order notice.', '/store?section=orders');

  PERFORM set_config('app.bypass_dm_check', 'on', true);
  BEGIN
    INSERT INTO public.direct_messages (sender_id, sender_username, recipient_id, content)
    VALUES (_s.seller_id, COALESCE(_seller_username, 'seller'), _winner_id,
      '🏆 You won "' || _item_name || '" for $' || _winning_bid ||
      CASE WHEN _ship_for_this > 0 THEN ' + $' || _ship_for_this || ' shipping' ELSE '' END || '. Your saved card is charged automatically; if it does not go through, pay in the show or under Payment Required in My Orders.');
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'winner DM failed: %', SQLERRM;
  END;

  INSERT INTO public.stream_payment_events
    (stream_id, seller_id, buyer_id, buyer_username, order_id, event_type, amount, item_label, message)
  VALUES
    (_stream_id, _s.seller_id, _winner_id, _winner_username, _order_id, 'payment_pending', _winning_bid, _label,
     'Awaiting payment for auction win');

  INSERT INTO public.audit_logs (actor_id, action, target_type, target_id, meta)
    VALUES (_caller, 'auction_finalized', 'live_stream', _stream_id,
            jsonb_build_object('winner_id', _winner_id, 'amount', _winning_bid, 'shipping_amount', _ship_for_this, 'order_id', _order_id, 'round', _next_round));

  RETURN jsonb_build_object('ok', true, 'order_id', _order_id, 'winner_id', _winner_id, 'winner_username', _winner_username, 'amount', _winning_bid, 'shipping_amount', _ship_for_this, 'round_number', _next_round);
END;
$function$;

DROP POLICY IF EXISTS "Buyers delete own unpaid orders" ON public.orders;
CREATE POLICY "Buyers delete own unpaid orders" ON public.orders
  FOR DELETE TO authenticated
  USING (auth.uid() = buyer_id AND payment_status = 'awaiting_payment' AND stream_id IS NULL);

COMMIT;
