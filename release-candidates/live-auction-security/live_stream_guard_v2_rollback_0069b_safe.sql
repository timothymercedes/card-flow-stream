-- =============================================================================
-- ROLLBACK for live_stream_guard_v2.sql — 0069B-SAFE VERSION (Dec 3 2026)
-- UNAPPLIED; run only with owner approval. SUPERSEDES live_stream_guard_v2_rollback.sql.
--
-- Why: the earlier rollback always restored the pre-V2 trigger text, which names
-- live_streams.cf_whip_url. If camera-security 0069B ran before Guard V2, that column
-- no longer exists, so the earlier rollback would have re-created a trigger that
-- refers to a removed column.
--
-- This version restores "what was live before Guard V2" for the schema it finds:
--   * cf_whip_url still present  -> the pre-V2 trigger text, byte for byte
--     (same result as the earlier rollback; defect included: bidding is broken).
--   * cf_whip_url already removed -> the pre-V2 trigger text with exactly the lines
--     0069B removes (same rule, same order), i.e. the trigger 0069B left behind.
-- place_live_bid / finalize_auction_round / buy_live_auction_now are restored exactly
-- as in the earlier rollback (unchanged below).
-- =============================================================================
BEGIN;

DO $rollback_trigger$
DECLARE
  v_body text := $pre_v2_body$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  -- Never let a non-owner persist Cloudflare ingest secrets.
  IF v_uid IS DISTINCT FROM OLD.seller_id THEN
    NEW.cf_live_input_id := OLD.cf_live_input_id;
    NEW.cf_rtmps_url    := OLD.cf_rtmps_url;
    NEW.cf_stream_key   := OLD.cf_stream_key;
  END IF;

  IF v_uid = OLD.seller_id THEN
    RETURN NEW;
  END IF;

  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  -- Bidders may ONLY change current_bid + current_bidder_id.
  -- Force every other column back to its previous value.
  NEW.id                          := OLD.id;
  NEW.seller_id                   := OLD.seller_id;
  NEW.title                       := OLD.title;
  NEW.description                 := OLD.description;
  NEW.status                      := OLD.status;
  NEW.is_active                   := OLD.is_active;
  NEW.created_at                  := OLD.created_at;
  NEW.started_at                  := OLD.started_at;
  NEW.ended_at                    := OLD.ended_at;
  NEW.winner_id                   := OLD.winner_id;
  NEW.winner_username             := OLD.winner_username;
  NEW.winning_bid                 := OLD.winning_bid;
  NEW.starting_bid                := OLD.starting_bid;
  NEW.shipping_price              := OLD.shipping_price;
  NEW.shipping_method             := OLD.shipping_method;
  NEW.item_image_url              := OLD.item_image_url;
  NEW.thumbnail_url               := OLD.thumbnail_url;
  NEW.cf_playback_hls             := OLD.cf_playback_hls;
  NEW.cf_video_uid                := OLD.cf_video_uid;
  NEW.cf_whip_url                 := OLD.cf_whip_url;
  NEW.cf_live_input_id            := OLD.cf_live_input_id;
  NEW.cf_rtmps_url                := OLD.cf_rtmps_url;
  NEW.cf_stream_key               := OLD.cf_stream_key;
  NEW.break_mode                  := OLD.break_mode;
  NEW.quick_start_enabled         := OLD.quick_start_enabled;
  NEW.default_timer_sec           := OLD.default_timer_sec;
  NEW.default_starting_bid        := OLD.default_starting_bid;
  NEW.chat_slow_mode_sec          := OLD.chat_slow_mode_sec;
  NEW.sudden_death_enabled        := OLD.sudden_death_enabled;
  NEW.sudden_death_max_triggers   := OLD.sudden_death_max_triggers;
  NEW.sudden_death_seconds_added  := OLD.sudden_death_seconds_added;
  NEW.quantity                    := OLD.quantity;
  NEW.auction_reveal_mode         := OLD.auction_reveal_mode;

  -- Validate the only allowed change.
  IF NEW.current_bid IS DISTINCT FROM OLD.current_bid THEN
    IF OLD.current_bid IS NOT NULL AND NEW.current_bid <= OLD.current_bid THEN
      RAISE EXCEPTION 'New bid must exceed current bid';
    END IF;
    IF NEW.current_bidder_id IS DISTINCT FROM v_uid THEN
      RAISE EXCEPTION 'Bidder must be the authenticated user';
    END IF;
  ELSIF NEW.current_bidder_id IS DISTINCT FROM OLD.current_bidder_id THEN
    -- No bid change but bidder field changed -> reject
    RAISE EXCEPTION 'Cannot change current_bidder_id without raising the bid';
  END IF;

  RETURN NEW;
END;
$pre_v2_body$;
  v_out  text;
  v_line text;
  v_has_whip boolean := EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.live_streams'::regclass
                                 AND attname = 'cf_whip_url' AND NOT attisdropped);
BEGIN
  v_out := v_body;
  IF NOT v_has_whip THEN
    -- Same line rule as 0069B_public_whip_retirement.sql.
    FOREACH v_line IN ARRAY string_to_array(v_body, E'\n') LOOP
      IF v_line ~ '^\s*NEW\.(cf_whip_url|cf_live_input_id|cf_rtmps_url|cf_stream_key)\s*:=\s*OLD\.\1;\s*$' THEN
        IF v_line LIKE '%cf_whip_url%' OR NOT EXISTS (SELECT 1 FROM pg_attribute
            WHERE attrelid = 'public.live_streams'::regclass AND NOT attisdropped
              AND attname = (regexp_match(v_line, 'NEW\.([a-z_]+)'))[1]) THEN
          v_out := replace(v_out, v_line, '');
        END IF;
      END IF;
    END LOOP;
    IF v_out ILIKE '%cf_whip_url%' THEN
      RAISE EXCEPTION 'rollback: unhandled cf_whip_url reference; nothing changed';
    END IF;
  END IF;
  EXECUTE 'CREATE OR REPLACE FUNCTION public.live_streams_restrict_bidder_update() RETURNS trigger '
       || 'LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''public'' AS ' || quote_literal(v_out);
  RAISE NOTICE 'Guard V2 rollback: trigger restored for a schema % cf_whip_url (md5 %)',
    CASE WHEN v_has_whip THEN 'WITH' ELSE 'WITHOUT' END, md5(v_out);
END
$rollback_trigger$;


DROP TRIGGER IF EXISTS trg_live_streams_restrict_bidder ON public.live_streams;
CREATE TRIGGER trg_live_streams_restrict_bidder
  BEFORE UPDATE ON public.live_streams
  FOR EACH ROW EXECUTE FUNCTION public.live_streams_restrict_bidder_update();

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
  IF _amount IS NULL OR _amount <= 0 THEN RAISE EXCEPTION 'Invalid bid amount'; END IF;
  IF public.is_bid_restricted(_uid) THEN RAISE EXCEPTION 'Account is currently restricted from bidding. Contact support.'; END IF;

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

  SELECT COUNT(*) INTO _unpaid FROM public.orders WHERE buyer_id = _uid AND payment_status = 'awaiting_payment';
  IF _unpaid > 0 THEN RAISE EXCEPTION 'Pay your pending order before bidding'; END IF;

  SELECT * INTO _s FROM public.live_streams WHERE id = _stream_id FOR UPDATE;
  IF _s.id IS NULL THEN RAISE EXCEPTION 'Stream not found'; END IF;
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

DROP FUNCTION IF EXISTS public.buy_live_auction_now(uuid);

COMMIT;
