-- UNAPPLIED REVIEW CANDIDATE ONLY — NOT REGISTERED IN ANY MIGRATION JOURNAL.
-- Coordinates with application code that reads WHIP only from live_stream_credentials.
-- No secret values are logged. Public HLS/playback metadata remains unchanged.
BEGIN;

-- Fail closed: an active host session must be migrated with a separately reviewed zero-disruption plan.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.live_streams
    WHERE cf_whip_url IS NOT NULL AND COALESCE(is_demo, false) = false
      AND status IN ('live', 'paused')
  ) THEN
    RAISE EXCEPTION 'Active non-demo stream with WHIP requires a coordinated host-session cutover';
  END IF;
END $$;

ALTER TABLE public.live_stream_credentials ADD COLUMN IF NOT EXISTS cf_whip_url text;
COMMENT ON COLUMN public.live_stream_credentials.cf_whip_url IS
  'Secret WHIP publish credential. Owner-bound reads only; never expose through public stream projections.';

-- Every historical public value must already have its credential row; never silently discard one.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.live_streams s
    LEFT JOIN public.live_stream_credentials c ON c.stream_id = s.id
    WHERE s.cf_whip_url IS NOT NULL AND c.stream_id IS NULL
  ) THEN
    RAISE EXCEPTION 'WHIP backfill stopped: a stream has no private credential row';
  END IF;
END $$;

UPDATE public.live_stream_credentials c
SET cf_whip_url = s.cf_whip_url
FROM public.live_streams s
WHERE s.id = c.stream_id
  AND s.cf_whip_url IS NOT NULL
  AND c.cf_whip_url IS DISTINCT FROM s.cf_whip_url;

-- Verify preservation and exact correspondence before removing the public source.
DO $$
DECLARE
  public_count integer;
  private_count integer;
BEGIN
  SELECT count(*) INTO public_count FROM public.live_streams WHERE cf_whip_url IS NOT NULL;
  SELECT count(*) INTO private_count
  FROM public.live_stream_credentials c
  JOIN public.live_streams s ON s.id = c.stream_id
  WHERE c.cf_whip_url IS NOT NULL;
  IF public_count <> private_count THEN
    RAISE EXCEPTION 'WHIP backfill count mismatch stopped the cutover';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.live_streams s
    JOIN public.live_stream_credentials c ON c.stream_id = s.id
    WHERE s.cf_whip_url IS DISTINCT FROM c.cf_whip_url
  ) THEN
    RAISE EXCEPTION 'WHIP backfill value mismatch stopped the cutover';
  END IF;
END $$;

-- Keep bidder writes working after the column drop: remove the obsolete WHIP field
-- from the existing restrictive trigger while preserving every other guard verbatim.
CREATE OR REPLACE FUNCTION public.live_streams_restrict_bidder_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  -- A SECURITY INVOKER trigger sees the outer SECURITY DEFINER RPC owner as current_user.
  -- Direct bidders remain their own role; there is no client-settable GUC trust signal.
  IF current_user = (
    SELECT pg_get_userbyid(c.relowner) FROM pg_class c
    WHERE c.oid = 'public.live_streams'::regclass
  ) THEN
    RETURN NEW;
  END IF;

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

  NEW.id                          := OLD.id;
  NEW.seller_id                   := OLD.seller_id;
  NEW.title                       := OLD.title;
  NEW.description                 := OLD.description;
  NEW.status                      := OLD.status;
  NEW.is_active                   := OLD.is_active;
  NEW.created_at                  := OLD.created_at;
  NEW.started_at                  := OLD.started_at;
  NEW.ended_at                    := OLD.ended_at;
  NEW.ends_at                     := OLD.ends_at;
  NEW.snipe_price                 := OLD.snipe_price;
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

  IF NEW.current_bid IS DISTINCT FROM OLD.current_bid THEN
    IF OLD.current_bid IS NOT NULL AND NEW.current_bid <= OLD.current_bid THEN
      RAISE EXCEPTION 'New bid must exceed current bid';
    END IF;
    IF NEW.current_bidder_id IS DISTINCT FROM v_uid THEN
      RAISE EXCEPTION 'Bidder must be the authenticated user';
    END IF;
  ELSIF NEW.current_bidder_id IS DISTINCT FROM OLD.current_bidder_id THEN
    RAISE EXCEPTION 'Cannot change current_bidder_id without raising the bid';
  END IF;

  RETURN NEW;
END;
$function$;

-- Dropping the column is required while table-level SELECT grants remain.
-- A column-level REVOKE alone is not an effective deny in PostgreSQL.
ALTER TABLE public.live_streams DROP COLUMN cf_whip_url;

COMMIT;
