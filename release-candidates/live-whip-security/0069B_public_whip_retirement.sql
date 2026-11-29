-- UNAPPLIED REVIEW CANDIDATE B. Separate approval required AFTER A + verified app/endpoint cutover.
-- No client fallback to old public WHIP. A migration cannot inspect deployed JS/Edge code:
-- an operator must attest reviewed rollout with SET LOCAL pullbid.whip_app_cutover_reviewed =
-- 'private-whip-only-v1' INSIDE THIS TRANSACTION (not a security role or a browser setting).
-- Default is refusal. Do not auto-set this marker in the candidate.
BEGIN;
LOCK TABLE public.live_streams, public.live_stream_credentials, public.obs_profiles,
  public.profiles IN ACCESS EXCLUSIVE MODE;
DO $$
DECLARE expected_body text := $reviewed_body$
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
$reviewed_body$;
  actual_body text; definition text; old_line text;
BEGIN
  IF current_setting('pullbid.whip_app_cutover_reviewed',true) IS DISTINCT FROM 'private-whip-only-v1' THEN
    RAISE EXCEPTION 'Phase B requires separately reviewed application and endpoint cutover attestation';
  END IF;
  IF col_description('public.live_stream_credentials'::regclass,
      (SELECT attnum FROM pg_attribute WHERE attrelid='public.live_stream_credentials'::regclass
        AND attname='cf_whip_url' AND NOT attisdropped)) IS DISTINCT FROM
      'WHIP_PHASE_A_RECONCILED_61_V1: owner-only publishing secret; historical source retained for ordered app cutover.' THEN
    RAISE EXCEPTION 'Phase B requires committed phase A';
  END IF;
  -- Repeat after an already committed B is a no-op, but never infer A from column absence.
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.live_streams'::regclass
      AND attname='cf_whip_url' AND NOT attisdropped) THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid='public.live_stream_credentials'::regclass AND relrowsecurity)
     OR NOT EXISTS (SELECT 1 FROM pg_class WHERE oid='public.obs_profiles'::regclass AND relrowsecurity)
     OR (SELECT count(*) FROM pg_policy WHERE NOT polpermissive AND polcmd='*'
       AND ((polrelid='public.live_stream_credentials'::regclass AND polname='whip_owner_boundary')
         OR (polrelid='public.obs_profiles'::regclass AND polname='whip_obs_owner_boundary')))<>2 THEN
    RAISE EXCEPTION 'Phase B owner-only policy prerequisites changed';
  END IF;
  IF (SELECT count(*) FROM public.live_streams WHERE cf_whip_url IS NOT NULL)<>61
     OR (SELECT count(*) FROM public.live_streams s JOIN public.live_stream_credentials c ON c.stream_id=s.id
       WHERE s.cf_whip_url IS NOT NULL AND s.cf_whip_url IS NOT DISTINCT FROM c.cf_whip_url)<>61 THEN
    RAISE EXCEPTION 'Phase B historical reconciliation changed';
  END IF;
  IF EXISTS (SELECT 1 FROM public.live_streams s WHERE s.cf_whip_url IS NOT NULL
      AND (s.seller_id IS NULL OR (SELECT count(*) FROM public.profiles p WHERE p.id=s.seller_id)<>1)) THEN
    RAISE EXCEPTION 'Phase B ownership changed';
  END IF;
  IF EXISTS (SELECT 1 FROM public.live_streams WHERE status IN ('live','paused') AND NOT COALESCE(is_demo,false)) THEN
    RAISE EXCEPTION 'Phase B requires quiescent genuine host sessions';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_publication WHERE puballtables)
     OR EXISTS (SELECT 1 FROM pg_publication_rel WHERE prrelid IN
       ('public.live_stream_credentials'::regclass,'public.obs_profiles'::regclass)) THEN
    RAISE EXCEPTION 'Phase B private realtime contract changed';
  END IF;
  -- Only this known dependency can be changed automatically. New RPC/view dependencies block.
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='public' AND p.prosrc ILIKE '%cf_whip_url%'
      AND p.oid <> 'public.live_streams_restrict_bidder_update()'::regprocedure) THEN
    RAISE EXCEPTION 'Phase B unexpected WHIP function dependency requires review';
  END IF;
  SELECT prosrc,pg_get_functiondef(oid) INTO actual_body,definition
    FROM pg_proc WHERE oid='public.live_streams_restrict_bidder_update()'::regprocedure;
  IF actual_body IS DISTINCT FROM expected_body THEN
    RAISE EXCEPTION 'Phase B trigger differs from reviewed repository definition; obtain metadata-only definition review';
  END IF;
  -- Remove only assignment lines for retired columns; retain all bid validation, HLS and trigger attributes.
  FOREACH old_line IN ARRAY string_to_array(actual_body,E'\n') LOOP
    IF old_line ~ '^\s*NEW\.(cf_whip_url|cf_live_input_id|cf_rtmps_url|cf_stream_key)\s*:=\s*OLD\.\1;\s*$' THEN
      IF old_line LIKE '%cf_whip_url%' OR NOT EXISTS (SELECT 1 FROM pg_attribute
          WHERE attrelid='public.live_streams'::regclass AND NOT attisdropped
          AND attname=(regexp_match(old_line,'NEW\.([a-z_]+)'))[1]) THEN
        definition := replace(definition,old_line,'');
      END IF;
    END IF;
  END LOOP;
  IF definition ILIKE '%cf_whip_url%' THEN
    RAISE EXCEPTION 'Phase B unhandled trigger WHIP reference';
  END IF;
  EXECUTE definition;
  -- RESTRICT is intentional: unknown views/dependencies abort the entire transaction, never CASCADE.
  ALTER TABLE public.live_streams DROP COLUMN cf_whip_url RESTRICT;
END $$;
COMMIT;
