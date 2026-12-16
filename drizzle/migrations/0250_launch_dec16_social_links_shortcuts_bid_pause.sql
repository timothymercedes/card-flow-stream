-- Launch fixes, Dec 16 2026 (owner-approved): three additive parts. Nothing existing is replaced or removed.
--   1. Personal profile social links (a saved, checked list on the member's own social identity).
--   2. Management Center shortcuts may be kept with the staff member's account (one more allowed kind).
--   3. New bids are refused while the host's own broadcast is confirmed down. Existing bids, rounds, orders and
--      payment holds are never touched; only the host's device can report the state, so one viewer's connection
--      problem can never pause a show.

-- 1 ---------------------------------------------------------------------------------------------------------
ALTER TABLE public.personal_social_identities ADD COLUMN IF NOT EXISTS social_links jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.personal_social_identities DROP CONSTRAINT IF EXISTS personal_social_links_shape;
ALTER TABLE public.personal_social_identities ADD CONSTRAINT personal_social_links_shape
  CHECK (jsonb_typeof(social_links) = 'array' AND jsonb_array_length(social_links) <= 8 AND pg_column_size(social_links) <= 4096);

-- 2 ---------------------------------------------------------------------------------------------------------
ALTER TABLE public.member_synced_state DROP CONSTRAINT IF EXISTS member_synced_state_kind;
ALTER TABLE public.member_synced_state ADD CONSTRAINT member_synced_state_kind
  CHECK (kind = ANY (ARRAY['home_layout'::text, 'nav_layout'::text, 'saved_collections'::text, 'recent_searches'::text, 'activity'::text, 'appearance'::text, 'mgmt_shortcuts'::text]));

-- 3 ---------------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.live_broadcast_health (
  stream_id uuid PRIMARY KEY REFERENCES public.live_streams(id) ON DELETE CASCADE,
  host_id uuid NOT NULL,
  state text NOT NULL CHECK (state IN ('up', 'down', 'untracked')),
  down_since timestamptz,
  heartbeat_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- A register browsers can neither read nor write: only the two functions below and the service role touch it.
REVOKE ALL ON public.live_broadcast_health FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.live_broadcast_health TO service_role;
ALTER TABLE public.live_broadcast_health ENABLE ROW LEVEL SECURITY;

-- The host's own device says whether its broadcast is up, down, or not sent from this device (outside encoder).
CREATE OR REPLACE FUNCTION public.report_broadcast_health(_stream_id uuid, _state text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  _uid uuid := auth.uid();
  _host uuid;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  IF _state IS NULL OR _state NOT IN ('up', 'down', 'untracked') THEN RAISE EXCEPTION 'Unknown broadcast state'; END IF;
  SELECT s.seller_id INTO _host FROM public.live_streams s WHERE s.id = _stream_id;
  IF _host IS NULL OR _host <> _uid THEN
    RAISE EXCEPTION 'Only the host can report this show''s broadcast' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.live_broadcast_health AS h (stream_id, host_id, state, down_since, heartbeat_at, updated_at)
  VALUES (_stream_id, _uid, _state, CASE WHEN _state = 'down' THEN now() END, now(), now())
  ON CONFLICT (stream_id) DO UPDATE SET
    host_id = EXCLUDED.host_id, state = EXCLUDED.state,
    down_since = CASE WHEN EXCLUDED.state = 'down' THEN COALESCE(h.down_since, now()) END,
    heartbeat_at = now(), updated_at = now();
  RETURN jsonb_build_object('ok', true, 'state', _state);
END $function$;
REVOKE ALL ON FUNCTION public.report_broadcast_health(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_broadcast_health(uuid, text) TO authenticated, service_role;

-- True only when the host's device reported the broadcast down, or was sending it and has been silent for a minute.
-- A show nobody reported for (older shows, outside encoders) is never paused.
CREATE OR REPLACE FUNCTION public.live_bidding_paused(_stream_id uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.live_broadcast_health h
    WHERE h.stream_id = _stream_id
      AND (h.state = 'down' OR (h.state = 'up' AND h.heartbeat_at < now() - interval '60 seconds')));
$function$;
REVOKE ALL ON FUNCTION public.live_bidding_paused(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.live_bidding_paused(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.live_bids_broadcast_guard()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF public.live_bidding_paused(NEW.stream_id) THEN
    RAISE EXCEPTION 'Bidding is paused while the host''s video reconnects. Earlier bids are safe.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION public.live_bids_broadcast_guard() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_live_bids_broadcast_guard ON public.live_bids;
CREATE TRIGGER trg_live_bids_broadcast_guard BEFORE INSERT ON public.live_bids
  FOR EACH ROW EXECUTE FUNCTION public.live_bids_broadcast_guard();
