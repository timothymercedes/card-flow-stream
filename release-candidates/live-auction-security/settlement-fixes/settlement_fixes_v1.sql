-- =============================================================================
-- UNAPPLIED REVIEW CANDIDATE — settlement fixes v1 (Dec 3 2026)
-- Layered on live_stream_guard_v2.sql (also unapplied). Not in supabase/migrations.
-- Apply to the shared database ONLY after separate, explicit owner approval, and
-- only AFTER live_stream_guard_v2.sql (the pre-flight below aborts otherwise).
--
-- FIX 1  Pause / end / inactivity auto-end can no longer strand a winning bidder.
-- FIX 2  Account deletion (and any other server code) cannot remove the high bidder
--        of an unsettled round; deletion waits until the round is settled.
-- FIX 3  One order per show round: a buyer winning two items at the same price in
--        one show gets two separate orders.
-- ALSO   record_stream_minutes() added to the guard's approved routines (Guard V2
--        alone would refuse the seller's streaming-minutes credit).
--
-- Unchanged: every fee, commission, payout, tax, shipping-cap, receipt and
-- notification rule; all grants, policies and roles on live_streams and orders.
-- Schema changes: ONE nullable column (orders.auction_round), two index
-- definitions, one trigger on orders, one new service-only function.
-- No existing row is modified.
-- =============================================================================
BEGIN;

-- Pre-flight: every routine replaced below must be exactly the reviewed version.
DO $preflight$
DECLARE _r record; _got text;
BEGIN
  FOR _r IN SELECT * FROM (VALUES
    ('live_streams_restrict_bidder_update()','b3504dd0debb336baef13e0880b0c43e'),
    ('finalize_auction_round(uuid)','3db6a6af4d7685b6d4c608c615b09dcf'),
    ('buy_live_auction_now(uuid)','2b03c98162e7af8c44ce31b31da45d2e'),
    ('sweep_inactive_streams()','82da40be46a0cd186446d713e6d09d96'),
    ('apply_live_stream_safety(uuid)','be9b4da2c5a1dd1fb0b48cbcec5bc750')
  ) AS t(sig, want) LOOP
    SELECT md5(prosrc) INTO _got FROM pg_proc WHERE oid = to_regprocedure('public.' || _r.sig);
    IF _got IS NULL THEN RAISE EXCEPTION 'preflight: public.% is missing (apply live_stream_guard_v2.sql first)', _r.sig; END IF;
    IF _got <> _r.want THEN RAISE EXCEPTION 'preflight: public.% differs from the reviewed definition; re-review before applying', _r.sig; END IF;
  END LOOP;
  IF to_regprocedure('public.record_stream_minutes(uuid)') IS NULL
     OR NOT (SELECT prosecdef AND pg_get_userbyid(proowner) = (SELECT pg_get_userbyid(proowner) FROM pg_proc
              WHERE oid = to_regprocedure('public.finalize_auction_round(uuid)'))
             FROM pg_proc WHERE oid = to_regprocedure('public.record_stream_minutes(uuid)')) THEN
    RAISE EXCEPTION 'preflight: record_stream_minutes(uuid) missing, not SECURITY DEFINER, or owned by another role';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema='public' AND table_name='orders' AND column_name='auction_round') THEN
    RAISE EXCEPTION 'preflight: orders.auction_round already exists';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname='public' AND tablename='orders'
                  AND indexname='uq_orders_stream_winner_bid'
                  AND indexdef ~ '\(stream_id, buyer_id, amount\) WHERE \(stream_id IS NOT NULL\)$') THEN
    RAISE EXCEPTION 'preflight: uq_orders_stream_winner_bid is not the reviewed definition';
  END IF;
END
$preflight$;

-- -----------------------------------------------------------------------------
-- FIX 3 (schema). orders.auction_round = the show round an auction order settles.
-- NULL for every existing order and for every non-auction order (break slots,
-- giveaways, queue buy-now), whose existing same-buyer/same-amount rule is kept.
-- -----------------------------------------------------------------------------
ALTER TABLE public.orders ADD COLUMN auction_round integer;
COMMENT ON COLUMN public.orders.auction_round IS
  'Live-show round settled by this order (set only by finalize_auction_round). NULL for legacy and non-auction orders.';

DROP INDEX public.uq_orders_stream_winner_bid;
CREATE UNIQUE INDEX uq_orders_stream_winner_bid ON public.orders (stream_id, buyer_id, amount)
  WHERE stream_id IS NOT NULL AND auction_round IS NULL;
CREATE UNIQUE INDEX uq_orders_stream_auction_round ON public.orders (stream_id, auction_round)
  WHERE stream_id IS NOT NULL AND auction_round IS NOT NULL;

-- Only the settlement engine may stamp a round, and a stamped round never changes.
CREATE FUNCTION public.orders_auction_round_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_ctx text;
  v_line text;
  v_frames text[] := ARRAY[]::text[];
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.auction_round IS DISTINCT FROM OLD.auction_round
       OR (OLD.auction_round IS NOT NULL AND NEW.stream_id IS DISTINCT FROM OLD.stream_id) THEN
      RAISE EXCEPTION 'The show round of an order cannot be changed' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.auction_round IS NULL THEN
    RETURN NEW;
  END IF;
  GET DIAGNOSTICS v_ctx = PG_CONTEXT;
  FOREACH v_line IN ARRAY string_to_array(v_ctx, E'\n') LOOP
    IF v_line ~ '^(PL/pgSQL|SQL) function ' THEN v_frames := v_frames || v_line; END IF;
  END LOOP;
  IF NEW.stream_id IS NULL
     OR COALESCE(array_length(v_frames, 1), 0) < 2
     OR v_frames[2] !~ '^PL/pgSQL function (public\.)?finalize_auction_round\(uuid\) line [0-9]+ at SQL statement$'
     OR NOT EXISTS (SELECT 1 FROM pg_proc p
                     WHERE p.oid = to_regprocedure('public.finalize_auction_round(uuid)')
                       AND p.prosecdef AND pg_get_userbyid(p.proowner) = current_user) THEN
    RAISE EXCEPTION 'Only auction settlement can assign a show round to an order' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.orders_auction_round_guard() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_orders_auction_round_guard
  BEFORE INSERT OR UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.orders_auction_round_guard();

-- -----------------------------------------------------------------------------
-- Guard trigger = Guard V2 plus the FIX 1 / FIX 2 rules and record_stream_minutes.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.live_streams_restrict_bidder_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_old jsonb := to_jsonb(OLD);
  v_ctx text;
  v_line text;
  v_frames text[] := ARRAY[]::text[];
  v_sig text;
  v_fn text;
  v_outer_ok boolean := true;
  v_owner_ok boolean := false;
  v_who text;
  v_allowed text[];
  v_changed text;
  v_running boolean;
  v_unsettled boolean;
  v_flex boolean;
  v_min_inc numeric;
  i int;
  -- Routines that may issue the UPDATE themselves (immediate caller frame).
  c_direct CONSTANT text[] := ARRAY[
    'place_live_bid(uuid,numeric)', 'buy_live_auction_now(uuid)', 'finalize_auction_round(uuid)',
    'admin_replay_finalize(uuid)', 'rearm_next_round(uuid)',
    'touch_live_stream_activity(uuid,text)', 'confirm_live_stream_active(uuid)',
    'extend_flex_live_session(uuid)', 'apply_live_stream_safety(uuid)', 'sweep_inactive_streams()',
    'record_stream_minutes(uuid)'];
  -- Routines allowed further up the call stack (they only call approved routines).
  c_outer CONSTANT text[] := ARRAY[
    'buy_live_auction_now(uuid)', 'admin_replay_finalize(uuid)', 'admin_force_rearm(uuid)',
    'sweep_stuck_auctions()', 'reconcile_auction_states()', 'run_platform_reconciliation()',
    'sweep_inactive_streams()'];  -- settles an expired round before an inactivity auto-end
  -- Seller: show presentation and management (no effect on who wins or what is owed).
  c_seller_show CONSTANT text[] := ARRAY[
    'allow_collab_requests','auction_reveal_mode','blocked_countries','break_characters',
    'break_force_visible','break_mode','break_slot_count','break_slot_prefix','break_slot_price',
    'break_teams','break_wheel_ends_at','break_wheel_last_winner_label',
    'break_wheel_last_winner_username','break_wheel_spinning','break_wheel_started_at',
    'break_wheel_target_slot','category','cf_playback_hls','chat_slow_mode_sec',
    'default_condition','default_starting_bid','default_timer_sec','ended_at','is_active','is_private',
    'ko_accepts_requests','ko_active','ko_destinations','ko_message','ko_started_at',
    'last_activity_at','last_activity_type','listing_type','pause_message','pause_started_at',
    'pause_until','pinned_card','quick_start_enabled','quick_start_quantity',
    'quick_start_remaining','recurrence','recurrence_until','scheduled_for',
    'ships_internationally','started_at','status','tcg_tags','thumbnail_url','title',
    'video_filter','voice_trigger_enabled','voice_trigger_phrase'];
  -- Seller: auction terms, locked while a bidder holds an unsettled round.
  c_seller_terms CONSTANT text[] := ARRAY[
    'starting_bid','min_bid_increment','shipping_price','shipping_method','shipping_service_tier',
    'current_item','item_description','current_condition','current_tcg_number','current_tcg_set',
    'item_image_url','quantity','quantity_remaining','sudden_death_enabled',
    'sudden_death_max_triggers','sudden_death_seconds_added'];
  -- Seller: round-state fields, each with its own narrow rule below.
  c_seller_round CONSTANT text[] := ARRAY[
    'current_bid','current_bidder_id','winner_id','winning_bid','winner_username',
    'ends_at','snipe_extends','sudden_death_active','snipe_price'];
  -- Admin/owner direct moderation of another seller's show.
  c_staff CONSTANT text[] := ARRAY[
    'status','is_active','ended_at','auto_end_reason','pause_until','pause_message',
    'pause_started_at','chat_slow_mode_sec','ko_active','last_activity_at','last_activity_type'];
BEGIN
  -- 1. Service role, by the verified token only. auth.role() is read from the JWT
  --    claims PostgREST sets after verifying the signature; clients cannot set those
  --    settings themselves. The database session role (current_user) is NOT accepted:
  --    a session without a verified token is handled by the rules below.
  v_running   := OLD.ends_at IS NOT NULL AND OLD.ends_at > now();
  v_unsettled := OLD.current_bidder_id IS NOT NULL
                 AND NOT (OLD.winner_id IS NOT DISTINCT FROM OLD.current_bidder_id
                          AND OLD.winning_bid IS NOT DISTINCT FROM OLD.current_bid);

  IF auth.role() = 'service_role' THEN
    -- FIX 2: even trusted server code (account deletion, maintenance) may not remove
    -- or replace the high bidder, or alter the held bid, of an unsettled round on a
    -- show that can still be settled. Everything else stays available to it.
    IF v_unsettled AND OLD.status IN ('live', 'paused')
       AND (NEW.current_bidder_id IS DISTINCT FROM OLD.current_bidder_id
            OR NEW.current_bid IS DISTINCT FROM OLD.current_bid) THEN
      RAISE EXCEPTION 'The high bidder of an unsettled round cannot be removed or changed; the round must be settled first'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  v_flex      := OLD.mode = 'show_off' OR OLD.stream_type = 'show_off';
  v_min_inc   := GREATEST(COALESCE(OLD.min_bid_increment, 1), 0.01);

  -- 2. Approved database routine? (engine-generated call stack; not client-settable)
  GET DIAGNOSTICS v_ctx = PG_CONTEXT;
  FOREACH v_line IN ARRAY string_to_array(v_ctx, E'\n') LOOP
    IF v_line ~ '^(PL/pgSQL|SQL) function ' THEN
      v_frames := v_frames || v_line;
    END IF;
  END LOOP;

  IF COALESCE(array_length(v_frames, 1), 0) >= 2
     AND v_frames[1] ~ '^PL/pgSQL function (public\.)?live_streams_restrict_bidder_update\(\) line [0-9]+ at GET DIAGNOSTICS$' THEN
    v_sig := (regexp_match(v_frames[2],
              '^PL/pgSQL function (?:public\.)?([a-z_]+\([a-z, ]*\)) line [0-9]+ at '))[1];
    IF v_sig = ANY (c_direct) THEN
      FOR i IN 3 .. array_length(v_frames, 1) LOOP
        IF COALESCE((regexp_match(v_frames[i],
              '^PL/pgSQL function (?:public\.)?([a-z_]+\([a-z, ]*\)) line [0-9]+ at '))[1], '')
           <> ALL (c_outer) THEN
          v_outer_ok := false;
        END IF;
      END LOOP;
      SELECT EXISTS (
        SELECT 1 FROM pg_proc p
         WHERE p.oid = to_regprocedure('public.' || v_sig)
           AND p.prosecdef
           AND pg_get_userbyid(p.proowner) = current_user)
        INTO v_owner_ok;
      IF v_outer_ok AND v_owner_ok THEN
        v_fn := v_sig;
      END IF;
    END IF;
  END IF;

  IF v_fn IS NOT NULL THEN
    v_who := v_fn;

    IF v_fn = 'place_live_bid(uuid,numeric)' THEN
      v_allowed := ARRAY['current_bid','current_bidder_id','ends_at','snipe_extends','sudden_death_active'];
      IF v_uid IS NULL OR NEW.current_bidder_id IS DISTINCT FROM v_uid THEN
        RAISE EXCEPTION 'Bidder must be the authenticated user';
      END IF;
      IF v_uid = OLD.seller_id THEN RAISE EXCEPTION 'Sellers cannot bid on their own stream'; END IF;
      IF v_flex THEN RAISE EXCEPTION 'Flex streams are social-only and do not accept bids'; END IF;
      IF OLD.status IS DISTINCT FROM 'live' OR NOT v_running THEN
        RAISE EXCEPTION 'Auction not running';
      END IF;
      IF OLD.winner_id IS NOT NULL THEN
        RAISE EXCEPTION 'This round is already settled; a new round must be started';
      END IF;
      IF NEW.current_bid IS NULL OR NEW.current_bid < COALESCE(OLD.current_bid, 0) + v_min_inc THEN
        RAISE EXCEPTION 'Bid must be at least the current bid plus the increment';
      END IF;
      IF NOT EXISTS (SELECT 1 FROM public.live_bids b
                      WHERE b.stream_id = OLD.id AND b.bidder_id = v_uid
                        AND b.amount = NEW.current_bid
                        AND b.round_number IS NOT DISTINCT FROM OLD.round_number) THEN
        RAISE EXCEPTION 'The show can only move to a bid that has been recorded';
      END IF;
      IF COALESCE(OLD.sudden_death_active, false) THEN
        IF NEW.sudden_death_active IS DISTINCT FROM false
           OR NEW.snipe_extends IS DISTINCT FROM OLD.snipe_extends
           OR NEW.ends_at IS NULL
           OR NEW.ends_at < now() + interval '1 second'
           OR NEW.ends_at > now() + interval '2 seconds' THEN
          RAISE EXCEPTION 'Invalid sudden-death resolution';
        END IF;
      ELSIF NEW.ends_at IS DISTINCT FROM OLD.ends_at
         OR NEW.snipe_extends IS DISTINCT FROM OLD.snipe_extends
         OR NEW.sudden_death_active IS DISTINCT FROM OLD.sudden_death_active THEN
        IF NOT COALESCE(OLD.sudden_death_enabled, false)
           OR OLD.ends_at - now() > interval '3 seconds'
           OR NEW.snipe_extends IS DISTINCT FROM COALESCE(OLD.snipe_extends, 0) + 1
           OR NEW.ends_at IS NULL OR NEW.ends_at <= OLD.ends_at
           OR NEW.ends_at > GREATEST(OLD.ends_at, now())
                            + make_interval(secs => GREATEST(1, COALESCE(OLD.sudden_death_seconds_added, 5)))
           OR NEW.sudden_death_active IS DISTINCT FROM
                (NEW.snipe_extends >= GREATEST(1, COALESCE(OLD.sudden_death_max_triggers, 3))) THEN
          RAISE EXCEPTION 'Invalid anti-snipe extension';
        END IF;
      END IF;

    ELSIF v_fn = 'buy_live_auction_now(uuid)' THEN
      v_allowed := ARRAY['current_bid','current_bidder_id','ends_at'];
      IF v_uid IS NULL OR NEW.current_bidder_id IS DISTINCT FROM v_uid OR v_uid = OLD.seller_id THEN
        RAISE EXCEPTION 'Instant-win buyer must be the authenticated non-seller';
      END IF;
      IF v_flex OR OLD.status IS DISTINCT FROM 'live' OR NOT v_running OR OLD.winner_id IS NOT NULL THEN
        RAISE EXCEPTION 'Instant win is not available for this round';
      END IF;
      IF OLD.snipe_price IS NULL OR NEW.current_bid IS DISTINCT FROM OLD.snipe_price
         OR OLD.snipe_price < COALESCE(OLD.current_bid, 0) + v_min_inc THEN
        RAISE EXCEPTION 'Instant-win amount must equal the configured instant-win price';
      END IF;
      IF NEW.ends_at IS NULL OR NEW.ends_at > now() THEN
        RAISE EXCEPTION 'Instant win must close the round immediately';
      END IF;
      IF NOT EXISTS (SELECT 1 FROM public.live_bids b
                      WHERE b.stream_id = OLD.id AND b.bidder_id = v_uid
                        AND b.amount = NEW.current_bid
                        AND b.round_number IS NOT DISTINCT FROM OLD.round_number) THEN
        RAISE EXCEPTION 'The show can only move to a bid that has been recorded';
      END IF;

    ELSIF v_fn = 'finalize_auction_round(uuid)' THEN
      v_allowed := ARRAY['winner_id','winning_bid','winner_username','round_number','ends_at'];
      IF v_flex OR OLD.status IS DISTINCT FROM 'live' OR OLD.ends_at IS NULL OR OLD.ends_at > now() THEN
        RAISE EXCEPTION 'Only an expired live auction round can be settled';
      END IF;
      IF NEW.round_number IS DISTINCT FROM COALESCE(OLD.round_number, 0) + 1 THEN
        RAISE EXCEPTION 'Closing a round must advance the round number by exactly one';
      END IF;
      IF OLD.current_bidder_id IS NULL THEN
        IF NEW.ends_at IS NOT NULL
           OR NEW.winner_id IS DISTINCT FROM OLD.winner_id
           OR NEW.winning_bid IS DISTINCT FROM OLD.winning_bid
           OR NEW.winner_username IS DISTINCT FROM OLD.winner_username THEN
          RAISE EXCEPTION 'A round without a bidder closes without a winner';
        END IF;
      ELSE
        IF NOT v_unsettled THEN RAISE EXCEPTION 'This round is already settled'; END IF;
        IF NEW.winner_id IS DISTINCT FROM OLD.current_bidder_id
           OR NEW.winning_bid IS DISTINCT FROM COALESCE(OLD.current_bid, 0)
           OR NEW.winner_username IS DISTINCT FROM
                (SELECT p.username FROM public.profiles p WHERE p.id = OLD.current_bidder_id)
           OR NEW.ends_at IS DISTINCT FROM OLD.ends_at THEN
          RAISE EXCEPTION 'Winner and winning bid must equal the recorded high bid';
        END IF;
      END IF;

    ELSIF v_fn = 'admin_replay_finalize(uuid)' THEN
      v_allowed := ARRAY['ends_at'];
      IF v_uid IS NULL OR NOT (public.has_role(v_uid, 'admin') OR public.has_role(v_uid, 'owner')) THEN
        RAISE EXCEPTION 'Only an administrator can close a round early';
      END IF;
      IF OLD.ends_at IS NULL OR NEW.ends_at IS NULL OR NEW.ends_at > OLD.ends_at OR NEW.ends_at > now() THEN
        RAISE EXCEPTION 'Early close may only move the timer into the past';
      END IF;

    ELSIF v_fn = 'rearm_next_round(uuid)' THEN
      v_allowed := ARRAY['ends_at','starting_bid','current_bid','current_bidder_id','winner_id',
                         'winning_bid','winner_username','pinned_card','snipe_extends',
                         'sudden_death_active','quick_start_remaining','last_activity_at','last_activity_type'];
      IF v_unsettled THEN
        RAISE EXCEPTION 'The next round cannot start while the current round has an unsettled winning bidder';
      END IF;
      IF NEW.current_bidder_id IS NOT NULL OR NEW.winner_id IS NOT NULL
         OR NEW.winning_bid IS NOT NULL OR NEW.winner_username IS NOT NULL THEN
        RAISE EXCEPTION 'A new round starts with no bidder and no winner';
      END IF;
      IF NEW.current_bid IS DISTINCT FROM OLD.current_bid AND NEW.current_bid IS DISTINCT FROM NEW.starting_bid THEN
        RAISE EXCEPTION 'A new round opens at its starting bid';
      END IF;
      IF NEW.snipe_extends IS DISTINCT FROM OLD.snipe_extends AND NEW.snipe_extends IS DISTINCT FROM 0 THEN
        RAISE EXCEPTION 'Anti-snipe counter can only reset to 0';
      END IF;
      IF NEW.sudden_death_active IS DISTINCT FROM OLD.sudden_death_active AND NEW.sudden_death_active THEN
        RAISE EXCEPTION 'Sudden death cannot be switched on by a round reset';
      END IF;
      IF NEW.quick_start_remaining IS DISTINCT FROM OLD.quick_start_remaining
         AND NEW.quick_start_remaining IS DISTINCT FROM OLD.quick_start_remaining - 1 THEN
        RAISE EXCEPTION 'Quick-start quantity can only count down by one';
      END IF;

    ELSIF v_fn = 'touch_live_stream_activity(uuid,text)' THEN
      v_allowed := ARRAY['last_activity_at','last_activity_type','inactivity_warning_at','inactivity_auto_end_after'];
    ELSIF v_fn = 'confirm_live_stream_active(uuid)' THEN
      v_allowed := ARRAY['last_host_confirmed_at','last_activity_at','last_activity_type',
                         'inactivity_warning_at','inactivity_auto_end_after'];
    ELSIF v_fn = 'extend_flex_live_session(uuid)' THEN
      v_allowed := ARRAY['flex_extended_until','stream_soft_reminder_at','last_activity_at','last_activity_type'];
    ELSIF v_fn IN ('apply_live_stream_safety(uuid)', 'sweep_inactive_streams()') THEN
      v_allowed := ARRAY['inactivity_warning_at','inactivity_auto_end_after','stream_soft_reminder_at',
                         'status','is_active','ended_at','auto_end_reason','pause_until','ko_active'];
      IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IS DISTINCT FROM 'ended' THEN
        RAISE EXCEPTION 'Inactivity safety may only end a show';
      END IF;
      -- FIX 1: an inactivity auto-end never strands a winning bidder.
      IF v_unsettled AND (NEW.status IS DISTINCT FROM OLD.status
                          OR NEW.is_active IS DISTINCT FROM OLD.is_active
                          OR NEW.ended_at IS DISTINCT FROM OLD.ended_at) THEN
        RAISE EXCEPTION 'Inactivity safety cannot end a show while a bidder holds an unsettled round';
      END IF;
    ELSIF v_fn = 'record_stream_minutes(uuid)' THEN
      -- Streaming-minutes credit (seller only, counts up, capped at one day).
      v_allowed := ARRAY['minutes_credited'];
      IF v_uid IS NULL OR v_uid IS DISTINCT FROM OLD.seller_id THEN
        RAISE EXCEPTION 'Only the show owner can record streaming minutes';
      END IF;
      IF NEW.minutes_credited IS NULL OR NEW.minutes_credited < COALESCE(OLD.minutes_credited, 0)
         OR NEW.minutes_credited > 1440 THEN
        RAISE EXCEPTION 'Streaming minutes can only count up, to at most 1440';
      END IF;
    END IF;

  ELSE
    -- 3. Direct writes (PostgREST) and unapproved routines.
    IF v_uid IS NULL THEN
      RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
    END IF;

    IF v_uid = OLD.seller_id THEN
      v_who := 'Sellers';
      v_allowed := c_seller_show || c_seller_terms || c_seller_round;

      -- FIX 1: a show cannot be paused or ended while a bidder holds an unsettled round.
      IF v_unsettled AND (
           (NEW.status IS DISTINCT FROM OLD.status AND NEW.status IS DISTINCT FROM 'live')
           OR (NEW.is_active IS DISTINCT FROM OLD.is_active AND NEW.is_active IS NOT TRUE)
           OR (NEW.ended_at IS DISTINCT FROM OLD.ended_at AND NEW.ended_at IS NOT NULL)) THEN
        IF v_running THEN
          RAISE EXCEPTION 'A bidder holds this round. Wait for the timer to finish (% seconds left) and the round to be settled before pausing or ending the show',
            CEIL(EXTRACT(EPOCH FROM (OLD.ends_at - now())))::int USING ERRCODE = '42501';
        END IF;
        RAISE EXCEPTION 'This round has a winning bidder that is not settled yet. Settle the round first, then pause or end the show'
          USING ERRCODE = '42501';
      END IF;

      IF v_unsettled THEN
        SELECT string_agg(n.key, ', ' ORDER BY n.key) INTO v_changed
          FROM jsonb_each(to_jsonb(NEW)) n
         WHERE n.key = ANY (c_seller_terms) AND n.value IS DISTINCT FROM (v_old -> n.key);
        IF v_changed IS NOT NULL THEN
          RAISE EXCEPTION 'Auction terms are locked while a bidder holds this round: %', v_changed
            USING ERRCODE = '42501';
        END IF;
      END IF;

      -- Bidder: never assignable by a seller; clearable only after settlement.
      IF NEW.current_bidder_id IS DISTINCT FROM OLD.current_bidder_id THEN
        IF NEW.current_bidder_id IS NOT NULL THEN
          RAISE EXCEPTION 'Sellers cannot assign a bidder; bids are recorded only through place_live_bid'
            USING ERRCODE = '42501';
        END IF;
        IF v_unsettled THEN
          RAISE EXCEPTION 'Sellers cannot remove the bidder of an unsettled round; it must be settled first'
            USING ERRCODE = '42501';
        END IF;
      END IF;

      -- Winner fields: never assignable by a seller; clearable only together with
      -- the bidder once the round is settled (start of a new round).
      IF NEW.winner_id IS DISTINCT FROM OLD.winner_id
         OR NEW.winning_bid IS DISTINCT FROM OLD.winning_bid
         OR NEW.winner_username IS DISTINCT FROM OLD.winner_username THEN
        IF NEW.winner_id IS NOT NULL OR NEW.winning_bid IS NOT NULL OR NEW.winner_username IS NOT NULL THEN
          RAISE EXCEPTION 'Sellers cannot assign a winner or winning bid; settlement happens only through finalize_auction_round'
            USING ERRCODE = '42501';
        END IF;
        IF v_unsettled OR NEW.current_bidder_id IS NOT NULL THEN
          RAISE EXCEPTION 'A settled result can only be cleared together with its bidder when a new round starts'
            USING ERRCODE = '42501';
        END IF;
      END IF;

      -- Current bid: an opening price only, settable only while nobody holds the bid.
      IF NEW.current_bid IS DISTINCT FROM OLD.current_bid THEN
        IF v_unsettled OR NEW.current_bidder_id IS NOT NULL THEN
          RAISE EXCEPTION 'Sellers cannot change the current bid while a bidder holds it'
            USING ERRCODE = '42501';
        END IF;
        IF NEW.current_bid IS NULL OR NEW.current_bid < 0 THEN
          RAISE EXCEPTION 'Opening price must be zero or more';
        END IF;
      END IF;

      -- Timer.
      IF NEW.ends_at IS DISTINCT FROM OLD.ends_at THEN
        IF v_unsettled THEN
          IF NOT v_running OR NEW.ends_at IS NULL OR NEW.ends_at <= OLD.ends_at THEN
            RAISE EXCEPTION 'While a bidder holds the round the timer can only be extended before it expires; an expired round must be settled first'
              USING ERRCODE = '42501';
          END IF;
        ELSIF NEW.ends_at IS NOT NULL AND NEW.ends_at > now() AND NOT v_running THEN
          IF NEW.current_bidder_id IS NOT NULL OR NEW.winner_id IS NOT NULL
             OR NEW.winning_bid IS NOT NULL OR NEW.winner_username IS NOT NULL
             OR COALESCE(NEW.snipe_extends, 0) <> 0 OR COALESCE(NEW.sudden_death_active, false) THEN
            RAISE EXCEPTION 'A new round must start with no bidder, no winner and reset anti-snipe state'
              USING ERRCODE = '42501';
          END IF;
        END IF;
      END IF;

      IF NEW.snipe_extends IS DISTINCT FROM OLD.snipe_extends
         AND (NEW.snipe_extends IS DISTINCT FROM 0 OR v_unsettled) THEN
        RAISE EXCEPTION 'The anti-snipe counter can only be reset to 0 between rounds' USING ERRCODE = '42501';
      END IF;
      IF NEW.sudden_death_active IS DISTINCT FROM OLD.sudden_death_active
         AND (NEW.sudden_death_active IS DISTINCT FROM false OR v_unsettled) THEN
        RAISE EXCEPTION 'Sudden death can only be reset between rounds' USING ERRCODE = '42501';
      END IF;
      IF NEW.snipe_price IS DISTINCT FROM OLD.snipe_price AND NEW.snipe_price IS NOT NULL THEN
        IF NEW.snipe_price <= 0 THEN RAISE EXCEPTION 'Instant-win price must be positive'; END IF;
        IF v_unsettled AND NEW.snipe_price < COALESCE(OLD.current_bid, 0) + v_min_inc THEN
          RAISE EXCEPTION 'Instant-win price must be at least the current bid plus the increment'
            USING ERRCODE = '42501';
        END IF;
      END IF;

    ELSIF public.has_role(v_uid, 'admin') OR public.has_role(v_uid, 'owner') THEN
      v_who := 'Staff';
      v_allowed := c_staff;
      -- FIX 1: a show cannot be paused or ended while a bidder holds an unsettled round.
      IF v_unsettled AND (
           (NEW.status IS DISTINCT FROM OLD.status AND NEW.status IS DISTINCT FROM 'live')
           OR (NEW.is_active IS DISTINCT FROM OLD.is_active AND NEW.is_active IS NOT TRUE)
           OR (NEW.ended_at IS DISTINCT FROM OLD.ended_at AND NEW.ended_at IS NOT NULL)) THEN
        IF v_running THEN
          RAISE EXCEPTION 'A bidder holds this round. Wait for the timer to finish (% seconds left) and the round to be settled before pausing or ending the show',
            CEIL(EXTRACT(EPOCH FROM (OLD.ends_at - now())))::int USING ERRCODE = '42501';
        END IF;
        RAISE EXCEPTION 'This round has a winning bidder that is not settled yet. Settle the round first, then pause or end the show'
          USING ERRCODE = '42501';
      END IF;
    ELSE
      RAISE EXCEPTION 'Direct changes to this live show are not permitted' USING ERRCODE = '42501';
    END IF;
  END IF;

  -- 4. Fail closed: any changed column outside the caller's list is rejected.
  SELECT string_agg(n.key, ', ' ORDER BY n.key) INTO v_changed
    FROM jsonb_each(to_jsonb(NEW)) n
   WHERE NOT (n.key = ANY (v_allowed)) AND n.value IS DISTINCT FROM (v_old -> n.key);
  IF v_changed IS NOT NULL THEN
    RAISE EXCEPTION '% may not change these live show fields: %', v_who, v_changed USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

-- -----------------------------------------------------------------------------
-- FIX 3. finalize_auction_round = Guard V2 version; orders keyed by show round.
-- -----------------------------------------------------------------------------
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
  IF public.is_bid_restricted(_uid) THEN RAISE EXCEPTION 'Account is currently restricted from bidding. Contact support.'; END IF;

  SELECT * INTO _s FROM public.live_streams WHERE id = _stream_id FOR UPDATE;
  IF _s.id IS NULL THEN RAISE EXCEPTION 'Stream not found'; END IF;
  IF _s.mode = 'show_off' OR _s.stream_type = 'show_off' THEN
    RAISE EXCEPTION 'Flex streams are social-only and do not offer instant-win purchases';
  END IF;

  IF _s.winner_id = _uid AND _s.winning_bid IS NOT NULL AND _s.winning_bid = _s.snipe_price THEN
    SELECT id INTO _order_id FROM public.orders
      WHERE stream_id = _stream_id AND auction_round = _s.round_number AND buyer_id = _uid
      LIMIT 1;
    IF _order_id IS NULL THEN
      SELECT id INTO _order_id FROM public.orders
        WHERE stream_id = _stream_id AND buyer_id = _uid AND auction_round IS NULL
        ORDER BY created_at DESC LIMIT 1;
    END IF;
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

  _result := public.finalize_auction_round(_stream_id);
  RETURN _result || jsonb_build_object('instant_win', true, 'amount', _price);
END;
$function$;

-- -----------------------------------------------------------------------------
-- FIX 1. Inactivity auto-end settles an expired round before ending the show.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sweep_inactive_streams()
 RETURNS TABLE(ended_stream_id uuid, reason text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  r record;
BEGIN
  -- Auto-end streams past their auto-end window
  FOR r IN
    SELECT ls.id, ls.creator_tier, ls.last_activity_at, ls.last_host_confirmed_at, ls.ends_at,
           (ls.current_bidder_id IS NOT NULL
            AND NOT (ls.winner_id IS NOT DISTINCT FROM ls.current_bidder_id
                     AND ls.winning_bid IS NOT DISTINCT FROM ls.current_bid)) AS unsettled,
           (ls.mode = 'show_off' OR ls.stream_type = 'show_off') AS flex,
           COALESCE(cst.inactive_auto_end_minutes, 40) AS auto_end_min,
           COALESCE(cst.inactive_warning_minutes, 30)  AS warn_min
      FROM public.live_streams ls
      LEFT JOIN public.creator_stream_tiers cst
             ON cst.tier = COALESCE(ls.creator_tier, 'standard')
     WHERE ls.status = 'live'
       AND ls.last_activity_at IS NOT NULL
  LOOP
    -- already-confirmed window? skip
    IF r.last_host_confirmed_at IS NOT NULL
       AND r.last_host_confirmed_at > now() - make_interval(mins => r.warn_min)
    THEN
      CONTINUE;
    END IF;

    IF r.last_activity_at < now() - make_interval(mins => r.auto_end_min) THEN
      -- FIX 1: never auto-end over a winning bidder. Settle the expired round first
      -- (same engine as a normal close); a round still running, or one that cannot
      -- be settled, keeps the show open and is retried on the next sweep.
      IF r.unsettled AND NOT r.flex THEN
        IF r.ends_at IS NULL OR r.ends_at > now() THEN
          IF r.ends_at IS NULL AND NOT EXISTS (
               SELECT 1 FROM public.audit_logs a
                WHERE a.action = 'inactivity_end_deferred_unsettled' AND a.target_id = r.id
                  AND a.created_at > now() - interval '1 hour') THEN
            INSERT INTO public.audit_logs (action, target_type, target_id, meta)
            VALUES ('inactivity_end_deferred_unsettled', 'live_stream', r.id,
                    jsonb_build_object('reason', 'unsettled bidder with no timer; needs staff review'));
          END IF;
          CONTINUE;
        END IF;
        BEGIN
          PERFORM public.finalize_auction_round(r.id);
        EXCEPTION WHEN OTHERS THEN
          INSERT INTO public.audit_logs (action, target_type, target_id, meta)
          VALUES ('inactivity_settle_failed', 'live_stream', r.id, jsonb_build_object('error', SQLERRM));
          CONTINUE;
        END;
      END IF;
      UPDATE public.live_streams
         SET status = 'ended',
             ended_at = now(),
             is_active = false,
             auto_end_reason = 'inactivity_auto_end'
       WHERE id = r.id AND status = 'live';
      ended_stream_id := r.id;
      reason := 'inactivity_auto_end';
      RETURN NEXT;
    ELSIF r.last_activity_at < now() - make_interval(mins => r.warn_min) THEN
      UPDATE public.live_streams
         SET inactivity_warning_at = COALESCE(inactivity_warning_at, now()),
             inactivity_auto_end_after = now() + make_interval(mins => r.auto_end_min - r.warn_min)
       WHERE id = r.id AND status = 'live';
    END IF;
  END LOOP;
END;
$function$;

CREATE OR REPLACE FUNCTION public.apply_live_stream_safety(_stream_id uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _changed integer := 0;
  _uid uuid := auth.uid();
BEGIN
  IF _uid IS NOT NULL AND auth.role() <> 'service_role'
     AND NOT (public.has_role(_uid,'admin') OR public.has_role(_uid,'owner') OR public.has_role(_uid,'moderator')) THEN
    IF _stream_id IS NULL THEN RETURN 0; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.live_streams ls WHERE ls.id = _stream_id AND ls.seller_id = _uid)
       AND NOT public.security_current_stream_mod(_stream_id) THEN
      RETURN 0;
    END IF;
  END IF;
  WITH candidates AS (
    SELECT ls.id,
      COALESCE(c.inactive_warning_minutes, 45) AS warn_min,
      COALESCE(c.inactive_auto_end_minutes, 75) AS end_min,
      COALESCE(c.flex_soft_limit_minutes, 180) AS flex_min
    FROM public.live_streams ls
    LEFT JOIN public.creator_stream_tiers c ON c.tier = ls.creator_tier
    WHERE ls.status = 'live' AND (_stream_id IS NULL OR ls.id = _stream_id)
  ), warned AS (
    UPDATE public.live_streams ls
    SET inactivity_warning_at = now(),
        inactivity_auto_end_after = now() + make_interval(mins => c.end_min - c.warn_min)
    FROM candidates c
    WHERE ls.id = c.id AND ls.inactivity_warning_at IS NULL
      AND ls.last_activity_at < now() - make_interval(mins => c.warn_min)
    RETURNING ls.id
  ), flex_reminded AS (
    UPDATE public.live_streams ls
    SET stream_soft_reminder_at = now()
    FROM candidates c
    WHERE ls.id = c.id AND ls.stream_type = 'show_off' AND ls.started_at IS NOT NULL
      AND COALESCE(ls.flex_extended_until, ls.started_at) < now()
      AND ls.started_at < now() - make_interval(mins => c.flex_min)
      AND (ls.stream_soft_reminder_at IS NULL OR ls.stream_soft_reminder_at < now() - interval '30 minutes')
    RETURNING ls.id
  ), ended AS (
    UPDATE public.live_streams ls
    SET status = 'ended', is_active = false, ended_at = now(),
        auto_end_reason = 'extended_inactivity', pause_until = NULL, ko_active = false
    FROM candidates c
    WHERE ls.id = c.id
      AND ls.last_activity_at < now() - make_interval(mins => c.end_min)
      AND (ls.inactivity_auto_end_after IS NULL OR ls.inactivity_auto_end_after <= now())
      -- FIX 1: shows holding an unsettled winning bidder are left to
      -- sweep_inactive_streams(), which settles the round before ending the show.
      AND NOT (ls.current_bidder_id IS NOT NULL
               AND NOT (ls.winner_id IS NOT DISTINCT FROM ls.current_bidder_id
                        AND ls.winning_bid IS NOT DISTINCT FROM ls.current_bid))
    RETURNING ls.id
  )
  SELECT (SELECT count(*) FROM warned) + (SELECT count(*) FROM flex_reminded) + (SELECT count(*) FROM ended)
  INTO _changed;
  RETURN COALESCE(_changed, 0);
END;
$function$;

-- -----------------------------------------------------------------------------
-- FIX 2. Account deletion asks the database to release the user's bidder
-- references. Unsettled high bids on live/paused shows block deletion (nothing is
-- changed); settled or dead references are released and audited. Server-only.
-- -----------------------------------------------------------------------------
CREATE FUNCTION public.account_deletion_release_bidder(_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _blocked jsonb;
  _released jsonb;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  IF _user_id IS NULL THEN RAISE EXCEPTION 'User required'; END IF;

  PERFORM 1 FROM public.live_streams WHERE current_bidder_id = _user_id ORDER BY id FOR UPDATE;

  SELECT jsonb_agg(jsonb_build_object('stream_id', s.id, 'status', s.status, 'current_bid', s.current_bid,
                                      'ends_at', s.ends_at) ORDER BY s.id)
    INTO _blocked
    FROM public.live_streams s
   WHERE s.current_bidder_id = _user_id
     AND s.status IN ('live', 'paused')
     AND NOT (s.winner_id IS NOT DISTINCT FROM s.current_bidder_id
              AND s.winning_bid IS NOT DISTINCT FROM s.current_bid);
  IF _blocked IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'unsettled_high_bid', 'streams', _blocked);
  END IF;

  SELECT jsonb_agg(jsonb_build_object('stream_id', s.id, 'status', s.status, 'current_bid', s.current_bid,
                                      'winner_id', s.winner_id, 'winning_bid', s.winning_bid,
                                      'round_number', s.round_number) ORDER BY s.id)
    INTO _released
    FROM public.live_streams s WHERE s.current_bidder_id = _user_id;

  IF _released IS NOT NULL THEN
    UPDATE public.live_streams SET current_bidder_id = NULL WHERE current_bidder_id = _user_id;
    INSERT INTO public.audit_logs (actor_id, action, target_type, target_id, meta)
    VALUES (_user_id, 'account_deletion_bidder_released', 'user', _user_id,
            jsonb_build_object('streams', _released));
  END IF;
  RETURN jsonb_build_object('ok', true, 'released', COALESCE(jsonb_array_length(_released), 0));
END;
$function$;
REVOKE ALL ON FUNCTION public.account_deletion_release_bidder(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_deletion_release_bidder(uuid) TO service_role;

COMMIT;
