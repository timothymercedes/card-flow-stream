-- =============================================================================
-- UNAPPLIED REVIEW CANDIDATE — live show auction guard (revision 2, Dec 2 2026)
-- Not in supabase/migrations and not registered in any migration journal.
-- Apply to the shared database ONLY after separate, explicit owner approval.
--
-- Replaces:  public.live_streams_restrict_bidder_update()   (BEFORE UPDATE trigger)
--            public.place_live_bid(uuid, numeric)
--            public.finalize_auction_round(uuid)
-- Creates:   public.buy_live_auction_now(uuid)              (not yet called by the app)
-- Unchanged: every fee, commission, payout, shipping-cap, order, receipt,
--            notification and audit rule inside the settlement engine.
--
-- Design (fail closed for every present and future column):
--  * Each caller class gets an explicit list of columns it may change. Any other
--    column that differs between OLD and NEW raises an error naming it, so new
--    columns are protected automatically.
--  * Sellers can NEVER assign a bidder, a winner or a winning bid, in any round
--    state. They may only clear those fields, and only once the round has been
--    settled by finalize_auction_round (or never had a bidder). They may set the
--    opening price only while nobody holds the bid.
--  * Database routines are trusted only when (a) the immediate caller frame in
--    PG_CONTEXT is an approved routine, (b) every outer frame is an approved
--    orchestrator, and (c) current_user is that routine's owner and the routine is
--    SECURITY DEFINER. Each routine then gets its own column list and checks.
--  * The trigger itself is SECURITY INVOKER so current_user reflects the caller:
--    "authenticated" for direct client writes, the owner only inside definer RPCs.
-- =============================================================================
BEGIN;

-- Pre-flight: the routines this guard trusts must exist, be SECURITY DEFINER and
-- share one owner. Anything unexpected aborts the whole migration.
DO $preflight$
DECLARE
  _sig text;
  _owner name;
  _ref name;
BEGIN
  SELECT pg_get_userbyid(proowner) INTO _ref FROM pg_proc
   WHERE oid = to_regprocedure('public.place_live_bid(uuid,numeric)');
  IF _ref IS NULL THEN RAISE EXCEPTION 'preflight: place_live_bid(uuid,numeric) missing'; END IF;
  FOREACH _sig IN ARRAY ARRAY[
    'finalize_auction_round(uuid)','rearm_next_round(uuid)','touch_live_stream_activity(uuid,text)',
    'confirm_live_stream_active(uuid)','extend_flex_live_session(uuid)','apply_live_stream_safety(uuid)',
    'sweep_inactive_streams()','admin_replay_finalize(uuid)','admin_force_rearm(uuid)',
    'sweep_stuck_auctions()','reconcile_auction_states()','run_platform_reconciliation()'] LOOP
    SELECT pg_get_userbyid(proowner) INTO _owner FROM pg_proc
     WHERE oid = to_regprocedure('public.' || _sig) AND prosecdef;
    IF _owner IS NULL THEN RAISE EXCEPTION 'preflight: % missing or not SECURITY DEFINER', _sig; END IF;
    IF _owner <> _ref THEN RAISE EXCEPTION 'preflight: % owned by % (expected %)', _sig, _owner, _ref; END IF;
  END LOOP;
END
$preflight$;

-- -----------------------------------------------------------------------------
-- 1. Trigger guard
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
    'extend_flex_live_session(uuid)', 'apply_live_stream_safety(uuid)', 'sweep_inactive_streams()'];
  -- Routines allowed further up the call stack (they only call approved routines).
  c_outer CONSTANT text[] := ARRAY[
    'buy_live_auction_now(uuid)', 'admin_replay_finalize(uuid)', 'admin_force_rearm(uuid)',
    'sweep_stuck_auctions()', 'reconcile_auction_states()', 'run_platform_reconciliation()'];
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
  IF auth.role() = 'service_role' THEN
    RETURN NEW;
  END IF;

  v_running   := OLD.ends_at IS NOT NULL AND OLD.ends_at > now();
  v_unsettled := OLD.current_bidder_id IS NOT NULL
                 AND NOT (OLD.winner_id IS NOT DISTINCT FROM OLD.current_bidder_id
                          AND OLD.winning_bid IS NOT DISTINCT FROM OLD.current_bid);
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
    END IF;

  ELSE
    -- 3. Direct writes (PostgREST) and unapproved routines.
    IF v_uid IS NULL THEN
      RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
    END IF;

    IF v_uid = OLD.seller_id THEN
      v_who := 'Sellers';
      v_allowed := c_seller_show || c_seller_terms || c_seller_round;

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

DROP TRIGGER IF EXISTS trg_live_streams_restrict_bidder ON public.live_streams;
CREATE TRIGGER trg_live_streams_restrict_bidder
  BEFORE UPDATE ON public.live_streams
  FOR EACH ROW EXECUTE FUNCTION public.live_streams_restrict_bidder_update();

-- -----------------------------------------------------------------------------
-- 2. place_live_bid — the bid row is written BEFORE the show moves, so a
--    duplicate can never leave the show changed while the caller is told
--    "duplicate". All checks, amounts and timing rules are unchanged.
-- -----------------------------------------------------------------------------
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

  SELECT COUNT(*) INTO _unpaid FROM public.orders WHERE buyer_id = _uid AND payment_status = 'awaiting_payment';
  IF _unpaid > 0 THEN RAISE EXCEPTION 'Pay your pending order before bidding'; END IF;

  SELECT * INTO _s FROM public.live_streams WHERE id = _stream_id FOR UPDATE;
  IF _s.id IS NULL THEN RAISE EXCEPTION 'Stream not found'; END IF;
  IF _s.mode = 'show_off' OR _s.stream_type = 'show_off' THEN
    RAISE EXCEPTION 'Flex streams are social-only and do not accept bids';
  END IF;

  -- Same-amount retry inside 2 seconds: report the earlier bid, write nothing.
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

  -- Decide the timing outcome first (unchanged rules).
  IF COALESCE(_s.sudden_death_active, false) THEN
    _new_ends := now() + interval '1200 milliseconds';
    _sd_win := true;
  ELSIF COALESCE(_s.sudden_death_enabled, false) AND _remaining_ms > 0 AND _remaining_ms <= 3000 THEN
    _new_ends := GREATEST(_s.ends_at, now()) + make_interval(secs => _sd_sec);
    _extended := true;
  END IF;

  -- Record the bid first. A unique collision aborts the whole call, so nothing
  -- (show state, audit) is left behind and the bidder sees a clear error.
  BEGIN
    INSERT INTO public.live_bids (stream_id, bidder_id, bidder_username, amount, round_number, was_anti_snipe, was_sudden_death)
    VALUES (_stream_id, _uid, _username, _amount, _s.round_number, _extended, _sd_win);
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'You already placed a $% bid in this round', _amount::text USING ERRCODE = 'unique_violation';
  END;

  IF _sd_win THEN
    UPDATE public.live_streams
      SET current_bid = _amount, current_bidder_id = _uid, ends_at = _new_ends, sudden_death_active = false
      WHERE id = _stream_id;
  ELSIF _extended THEN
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

  INSERT INTO public.audit_logs (actor_id, actor_username, action, target_type, target_id, meta)
  VALUES (_uid, _username, 'live_bid_placed', 'live_stream', _stream_id,
          jsonb_build_object('amount', _amount, 'prev_bid', _cur, 'extended', _extended, 'sudden_death_win', _sd_win));

  RETURN jsonb_build_object('ok', true, 'amount', _amount, 'extended', _extended, 'sudden_death_win', _sd_win);
END;
$function$;

-- -----------------------------------------------------------------------------
-- 3. finalize_auction_round — settlement engine unchanged except:
--    * Flex / not-live / timer-not-expired guards (from the reviewed candidate)
--    * a round with no bidder now also advances round_number, so every closed
--      round has its own number and a later round can never reuse its bid keys.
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
    SELECT id INTO _existing_order FROM public.orders
      WHERE stream_id = _stream_id AND buyer_id = _winner_id
      ORDER BY created_at DESC LIMIT 1;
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

-- -----------------------------------------------------------------------------
-- 4. buy_live_auction_now — unchanged from the reviewed candidate (bid row first,
--    then the show, then the same settlement engine in the same transaction).
-- -----------------------------------------------------------------------------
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

  _result := public.finalize_auction_round(_stream_id);
  RETURN _result || jsonb_build_object('instant_win', true, 'amount', _price);
END;
$function$;

-- New function only: Supabase default privileges would otherwise let anon execute it.
REVOKE ALL ON FUNCTION public.buy_live_auction_now(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.buy_live_auction_now(uuid) TO authenticated, service_role;
-- Existing grants on place_live_bid and finalize_auction_round are preserved by
-- CREATE OR REPLACE; no table, policy, role or column grant changes here.

COMMIT;
