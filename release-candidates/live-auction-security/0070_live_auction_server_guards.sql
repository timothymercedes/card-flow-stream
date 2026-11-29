-- UNAPPLIED REVIEW CANDIDATE ONLY — NOT REGISTERED IN ANY MIGRATION JOURNAL.
-- Apply only after 0068 history reconciliation and the coordinated WHIP cutover.
-- Preserves existing auction settlement, fees, commissions, payouts and notifications.
BEGIN;

CREATE OR REPLACE FUNCTION public.place_live_bid(_stream_id uuid, _amount numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _username text;
  _s public.live_streams%ROWTYPE;
  _unpaid int;
  _min_inc numeric;
  _cur numeric;
  _remaining_ms bigint;
  _extended boolean := false;
  _sd_win boolean := false;
  _new_ends timestamptz;
  _exts int;
  _sd_sec int;
  _sd_max int;
  _dup_id uuid;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  PERFORM set_config('app.auction_rpc', 'on', true);
  IF _amount IS NULL OR _amount <= 0 THEN RAISE EXCEPTION 'Invalid bid amount'; END IF;
  IF public.is_bid_restricted(_uid) THEN RAISE EXCEPTION 'Account is currently restricted from bidding. Contact support.'; END IF;

  SELECT COUNT(*) INTO _unpaid FROM public.orders WHERE buyer_id = _uid AND payment_status = 'awaiting_payment';
  IF _unpaid > 0 THEN RAISE EXCEPTION 'Pay your pending order before bidding'; END IF;

  SELECT * INTO _s FROM public.live_streams WHERE id = _stream_id FOR UPDATE;
  IF _s.id IS NULL THEN RAISE EXCEPTION 'Stream not found'; END IF;
  IF _s.mode = 'show_off' OR _s.stream_type = 'show_off' THEN
    RAISE EXCEPTION 'Flex streams are social-only and do not accept bids';
  END IF;

  -- Duplicate idempotency is safe only after the locked stream passes the Flex guard.
  SELECT id INTO _dup_id
  FROM public.live_bids
  WHERE stream_id = _stream_id
    AND bidder_id = _uid
    AND amount = _amount
    AND created_at > now() - interval '2 seconds'
  ORDER BY created_at DESC
  LIMIT 1;
  IF _dup_id IS NOT NULL THEN
    RETURN jsonb_build_object('ok', true, 'amount', _amount, 'duplicate', true);
  END IF;

  IF _s.seller_id = _uid THEN RAISE EXCEPTION 'Sellers cannot bid on their own stream'; END IF;
  IF _s.status <> 'live' THEN RAISE EXCEPTION 'Stream is not live'; END IF;
  IF _s.ends_at IS NULL OR _s.ends_at <= now() THEN RAISE EXCEPTION 'Auction not running'; END IF;
  IF public.is_bid_blocked(_stream_id, _uid) THEN RAISE EXCEPTION 'You are blocked from bidding here'; END IF;

  _cur := COALESCE(_s.current_bid, 0);
  _min_inc := GREATEST(COALESCE(_s.min_bid_increment, 1), 0.01);
  IF _amount < _cur + _min_inc THEN RAISE EXCEPTION 'Bid must be at least $%', (_cur + _min_inc)::text; END IF;

  SELECT username INTO _username FROM public.profiles WHERE id = _uid;
  _remaining_ms := EXTRACT(EPOCH FROM (_s.ends_at - now())) * 1000;
  _exts := COALESCE(_s.snipe_extends, 0);
  _sd_sec := GREATEST(1, COALESCE(_s.sudden_death_seconds_added, 5));
  _sd_max := GREATEST(1, COALESCE(_s.sudden_death_max_triggers, 3));

  IF COALESCE(_s.sudden_death_active, false) THEN
    _new_ends := now() + interval '1200 milliseconds';
    _sd_win := true;
    UPDATE public.live_streams
      SET current_bid = _amount, current_bidder_id = _uid, ends_at = _new_ends, sudden_death_active = false
      WHERE id = _stream_id;
  ELSIF COALESCE(_s.sudden_death_enabled, false) AND _remaining_ms > 0 AND _remaining_ms <= 3000 THEN
    _new_ends := GREATEST(_s.ends_at, now()) + make_interval(secs => _sd_sec);
    _extended := true;
    UPDATE public.live_streams
      SET current_bid = _amount,
          current_bidder_id = _uid,
          ends_at = _new_ends,
          snipe_extends = _exts + 1,
          sudden_death_active = ((_exts + 1) >= _sd_max)
      WHERE id = _stream_id;
  ELSE
    UPDATE public.live_streams
      SET current_bid = _amount, current_bidder_id = _uid
      WHERE id = _stream_id;
  END IF;

  BEGIN
    INSERT INTO public.live_bids (stream_id, bidder_id, bidder_username, amount, round_number, was_anti_snipe, was_sudden_death)
    VALUES (_stream_id, _uid, _username, _amount, _s.round_number, _extended, _sd_win);
  EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('ok', true, 'amount', _amount, 'duplicate', true);
  END;

  INSERT INTO public.audit_logs (actor_id, actor_username, action, target_type, target_id, meta)
  VALUES (_uid, _username, 'live_bid_placed', 'live_stream', _stream_id,
          jsonb_build_object('amount', _amount, 'prev_bid', _cur, 'extended', _extended, 'sudden_death_win', _sd_win));

  RETURN jsonb_build_object('ok', true, 'amount', _amount, 'extended', _extended, 'sudden_death_win', _sd_win);
END;
$function$;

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
BEGIN
  SELECT * INTO _s FROM public.live_streams WHERE id = _stream_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Stream not found';
  END IF;
  PERFORM set_config('app.auction_rpc', 'on', true);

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
  _label := _item_name;
  _next_round := COALESCE(_s.round_number, 0) + 1;

  IF _s.winner_id IS NOT NULL
     AND _s.winner_id = _winner_id
     AND COALESCE(_s.winning_bid, 0) = _winning_bid THEN
    SELECT id INTO _existing_order FROM public.orders
      WHERE stream_id = _stream_id AND buyer_id = _winner_id
      ORDER BY created_at DESC LIMIT 1;
    RETURN jsonb_build_object('ok', true, 'already_finalized', true, 'order_id', _existing_order);
  END IF;

  IF _winner_id IS NULL THEN
    UPDATE public.live_streams SET ends_at = NULL WHERE id = _stream_id;
    INSERT INTO public.audit_logs (actor_id, action, target_type, target_id, meta)
      VALUES (_caller, 'auction_no_winner', 'live_stream', _stream_id,
              jsonb_build_object('round', _next_round));
    RETURN jsonb_build_object('ok', true, 'no_winner', true);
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
      stream_id, condition, status, payment_status,
      ship_name, ship_address, ship_city, ship_state, ship_zip, ship_country
    ) VALUES (
      _winner_id, _s.seller_id, _label, _s.item_description,
      _winning_bid + _ship_for_this, _ship_for_this, _s.item_image_url, _stream_id,
      _s.current_condition, 'pending', 'awaiting_payment',
      COALESCE(_p.full_name, _winner_username), COALESCE(_p.address_line1, ''),
      COALESCE(_p.address_city, ''), COALESCE(_p.address_state, ''),
      COALESCE(_p.address_zip, ''), COALESCE(_p.address_country, 'US')
    ) RETURNING id INTO _order_id;
  EXCEPTION WHEN unique_violation THEN
    SELECT id INTO _order_id FROM public.orders
      WHERE stream_id = _stream_id AND buyer_id = _winner_id
      ORDER BY created_at DESC LIMIT 1;
  END;

  UPDATE public.live_streams SET
    winner_id = _winner_id,
    winning_bid = _winning_bid,
    winner_username = _winner_username,
    round_number = _next_round
  WHERE id = _stream_id;

  INSERT INTO public.notifications (user_id, sender_id, type, body, link)
    VALUES (_winner_id, _winner_id, 'won',
      '🎉 You won Bid #' || _next_round || ' "' || _item_name ||
      '" for $' || _winning_bid || '. Tap to pay now.', '/orders');

  INSERT INTO public.notifications (user_id, sender_id, type, body, link)
    VALUES (_s.seller_id, _s.seller_id, 'sale',
      '💰 Sold "' || _item_name || '" to @' || COALESCE(_winner_username,'buyer') ||
      ' for $' || _winning_bid, '/store');

  PERFORM set_config('app.bypass_dm_check', 'on', true);
  BEGIN
    INSERT INTO public.direct_messages (sender_id, sender_username, recipient_id, content)
    VALUES (_s.seller_id, COALESCE(_seller_username, 'seller'), _winner_id,
      '🏆 You won "' || _item_name || '" for $' || _winning_bid ||
      CASE WHEN _ship_for_this > 0 THEN ' + $' || _ship_for_this || ' shipping' ELSE '' END || '. Complete payment from your Orders/Cart.');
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

-- Atomic instant-win: only the stored server-side snipe price can close and settle a round.
CREATE OR REPLACE FUNCTION public.buy_live_auction_now(_stream_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _s public.live_streams%ROWTYPE;
  _price numeric;
  _minimum numeric;
  _unpaid integer;
  _username text;
  _order_id uuid;
  _result jsonb;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  PERFORM set_config('app.auction_rpc', 'on', true);
  IF public.is_bid_restricted(_uid) THEN RAISE EXCEPTION 'Account is currently restricted from bidding. Contact support.'; END IF;

  SELECT * INTO _s FROM public.live_streams WHERE id = _stream_id FOR UPDATE;
  IF _s.id IS NULL THEN RAISE EXCEPTION 'Stream not found'; END IF;
  IF _s.mode = 'show_off' OR _s.stream_type = 'show_off' THEN
    RAISE EXCEPTION 'Flex streams are social-only and do not offer instant-win purchases';
  END IF;

  -- Serialized retries return the existing result without another bid or order.
  IF _s.winner_id = _uid AND _s.winning_bid IS NOT NULL AND _s.winning_bid = _s.snipe_price THEN
    SELECT id INTO _order_id FROM public.orders
      WHERE stream_id = _stream_id AND buyer_id = _uid
      ORDER BY created_at DESC LIMIT 1;
    RETURN jsonb_build_object('ok', true, 'already_finalized', true, 'instant_win', true,
      'order_id', _order_id, 'winner_id', _uid, 'amount', _s.winning_bid);
  END IF;

  IF _s.winner_id IS NOT NULL THEN RAISE EXCEPTION 'Auction already has a winner'; END IF;
  IF _s.seller_id = _uid THEN RAISE EXCEPTION 'Sellers cannot buy their own stream'; END IF;
  IF _s.status IS DISTINCT FROM 'live' THEN RAISE EXCEPTION 'Stream is not live'; END IF;
  IF _s.ends_at IS NULL OR _s.ends_at <= now() THEN RAISE EXCEPTION 'Auction not running'; END IF;
  IF public.is_bid_blocked(_stream_id, _uid) THEN RAISE EXCEPTION 'You are blocked from bidding here'; END IF;
  IF _s.snipe_price IS NULL OR _s.snipe_price <= 0 THEN RAISE EXCEPTION 'Instant-win price is not available'; END IF;

  SELECT COUNT(*) INTO _unpaid FROM public.orders WHERE buyer_id = _uid AND payment_status = 'awaiting_payment';
  IF _unpaid > 0 THEN RAISE EXCEPTION 'Pay your pending order before bidding'; END IF;

  _price := _s.snipe_price;
  _minimum := COALESCE(_s.current_bid, 0) + GREATEST(COALESCE(_s.min_bid_increment, 1), 0.01);
  IF _price < _minimum THEN RAISE EXCEPTION 'Current bid has reached the instant-win price'; END IF;

  SELECT username INTO _username FROM public.profiles WHERE id = _uid;
  INSERT INTO public.live_bids (stream_id, bidder_id, bidder_username, amount, round_number, was_anti_snipe, was_sudden_death)
  VALUES (_stream_id, _uid, _username, _price, _s.round_number, false, false);

  UPDATE public.live_streams
    SET current_bid = _price, current_bidder_id = _uid, ends_at = now()
    WHERE id = _stream_id;

  INSERT INTO public.audit_logs (actor_id, actor_username, action, target_type, target_id, meta)
  VALUES (_uid, _username, 'live_auction_instant_win', 'live_stream', _stream_id,
          jsonb_build_object('amount', _price, 'round', _s.round_number));

  -- Same transaction and settlement engine as ordinary expired finalization.
  _result := public.finalize_auction_round(_stream_id);
  RETURN _result || jsonb_build_object('instant_win', true, 'amount', _price);
END;
$function$;

REVOKE ALL ON FUNCTION public.buy_live_auction_now(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buy_live_auction_now(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.rearm_next_round(_stream_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _s public.live_streams%ROWTYPE;
  _caller uuid := auth.uid();
  _is_admin boolean;
  _remaining int;
  _sec int;
  _start numeric;
BEGIN
  SELECT * INTO _s FROM public.live_streams WHERE id = _stream_id FOR UPDATE;
  IF _s.id IS NULL THEN RAISE EXCEPTION 'Stream not found'; END IF;
  PERFORM set_config('app.auction_rpc', 'on', true);
  IF _s.mode = 'show_off' OR _s.stream_type = 'show_off' THEN
    RAISE EXCEPTION 'Flex streams are social-only and cannot rearm auctions';
  END IF;

  _is_admin := _caller IS NOT NULL AND (public.has_role(_caller,'admin') OR public.has_role(_caller,'owner'));
  IF _caller IS NOT NULL AND NOT _is_admin AND _caller <> _s.seller_id THEN
    RAISE EXCEPTION 'Only the seller or admin can rearm';
  END IF;

  _remaining := GREATEST(0, COALESCE(_s.quick_start_remaining, 0));
  _sec := GREATEST(5, COALESCE(_s.default_timer_sec, 30));
  _start := GREATEST(0.01, COALESCE(_s.default_starting_bid, _s.starting_bid, 1));

  IF _remaining > 0 THEN
    UPDATE public.live_streams SET
      ends_at = now() + make_interval(secs => _sec),
      starting_bid = _start,
      current_bid = _start,
      current_bidder_id = NULL,
      winner_id = NULL,
      winning_bid = NULL,
      winner_username = NULL,
      pinned_card = NULL,
      snipe_extends = 0,
      sudden_death_active = false,
      quick_start_remaining = _remaining - 1,
      last_activity_at = now(),
      last_activity_type = 'round_rearmed'
    WHERE id = _stream_id;
  ELSE
    UPDATE public.live_streams SET
      ends_at = NULL,
      current_bidder_id = NULL,
      winner_id = NULL,
      winning_bid = NULL,
      winner_username = NULL,
      pinned_card = NULL
    WHERE id = _stream_id;
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, target_type, target_id, meta)
  VALUES (_caller, 'auction_rearmed', 'live_stream', _stream_id,
          jsonb_build_object('remaining', _remaining, 'timer_sec', _sec, 'starting_bid', _start));

  RETURN jsonb_build_object('ok', true, 'remaining', GREATEST(0, _remaining - 1));
END;
$function$;

CREATE OR REPLACE FUNCTION public.reconcile_auction_states()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _r record;
  _fixed integer := 0;
BEGIN
  FOR _r IN
    SELECT ls.id
      FROM public.live_streams ls
     WHERE ls.status = 'live'
       AND ls.mode IS DISTINCT FROM 'show_off'
       AND ls.stream_type IS DISTINCT FROM 'show_off'
       AND ls.ends_at IS NOT NULL
       AND ls.ends_at < now() - interval '2 minutes'
       AND ls.current_bidder_id IS NOT NULL
       AND NOT EXISTS (
         SELECT 1 FROM public.orders o
          WHERE o.stream_id = ls.id
            AND o.buyer_id = ls.current_bidder_id
            AND o.amount = ls.current_bid
       )
  LOOP
    BEGIN
      PERFORM public.finalize_auction_round(_r.id);
      _fixed := _fixed + 1;
    EXCEPTION WHEN OTHERS THEN
      INSERT INTO public.audit_logs (action, target_type, target_id, meta)
      VALUES ('reconcile_finalize_failed', 'live_stream', _r.id,
              jsonb_build_object('error', SQLERRM));
    END;
  END LOOP;
  RETURN _fixed;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sweep_stuck_auctions()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _row RECORD;
  _finalized int := 0;
  _rearmed int := 0;
  _errors int := 0;
BEGIN
  FOR _row IN
    SELECT id FROM public.live_streams
     WHERE status = 'live'
       AND mode IS DISTINCT FROM 'show_off'
       AND stream_type IS DISTINCT FROM 'show_off'
       AND ends_at IS NOT NULL
       AND ends_at < now() - interval '15 seconds'
       AND winner_id IS NULL
     LIMIT 50
  LOOP
    BEGIN
      PERFORM public.finalize_auction_round(_row.id);
      _finalized := _finalized + 1;
    EXCEPTION WHEN OTHERS THEN
      _errors := _errors + 1;
      INSERT INTO public.audit_logs (actor_id, action, target_type, target_id, meta)
      VALUES (NULL, 'auction_sweep_error', 'live_stream', _row.id,
              jsonb_build_object('error', SQLERRM));
    END;
  END LOOP;

  FOR _row IN
    SELECT id FROM public.live_streams
     WHERE status = 'live'
       AND mode IS DISTINCT FROM 'show_off'
       AND stream_type IS DISTINCT FROM 'show_off'
       AND winner_id IS NOT NULL
       AND ends_at IS NOT NULL
       AND ends_at < now() - interval '10 seconds'
       AND COALESCE(quick_start_remaining, 0) > 0
     LIMIT 50
  LOOP
    BEGIN
      PERFORM public.rearm_next_round(_row.id);
      _rearmed := _rearmed + 1;
    EXCEPTION WHEN OTHERS THEN
      _errors := _errors + 1;
    END;
  END LOOP;

  RETURN jsonb_build_object('finalized', _finalized, 'rearmed', _rearmed, 'errors', _errors);
END;
$function$;

COMMIT;
