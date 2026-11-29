-- UNAPPLIED REVIEW CANDIDATE ONLY — NOT REGISTERED IN ANY MIGRATION JOURNAL.
-- Apply after the coordinated WHIP/auction candidates. No secret values are logged.
BEGIN;

-- A boolean-only, non-recursive boundary. Participant rows exist only after acceptance.
CREATE OR REPLACE FUNCTION public.stream_can_read(_stream_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.live_streams s
    WHERE s.id = _stream_id
      AND (
        COALESCE(s.is_private, false) = false
        OR s.seller_id = auth.uid()
        OR public.has_role(auth.uid(), 'admin'::public.app_role)
        OR public.has_role(auth.uid(), 'owner'::public.app_role)
        OR EXISTS (
          SELECT 1 FROM public.stream_collab_participants p
          WHERE p.stream_id = s.id AND p.user_id = auth.uid()
        )
      )
  );
$$;
REVOKE ALL ON FUNCTION public.stream_can_read(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.stream_can_read(uuid) TO anon, authenticated, service_role;

DROP POLICY IF EXISTS "Streams public columns readable" ON public.live_streams;
CREATE POLICY "Streams readable with private audience"
  ON public.live_streams FOR SELECT TO anon, authenticated
  USING (public.stream_can_read(id));

DROP POLICY IF EXISTS "Participants viewable by all" ON public.stream_collab_participants;
CREATE POLICY "Participants readable with stream access"
  ON public.stream_collab_participants FOR SELECT TO anon, authenticated
  USING (public.stream_can_read(stream_id));

DROP POLICY IF EXISTS "Public can read cohost tracks" ON public.stream_cohost_tracks;
DROP POLICY IF EXISTS "Anyone authenticated can read cohost tracks" ON public.stream_cohost_tracks;
CREATE POLICY "Cohost tracks readable with stream access"
  ON public.stream_cohost_tracks FOR SELECT TO anon, authenticated
  USING (public.stream_can_read(stream_id));

-- Acceptance triggers are SECURITY DEFINER and still insert participants. A direct self-insert
-- is not an acceptance proof and must not grant private-room access.
DROP POLICY IF EXISTS "Host manages participants insert" ON public.stream_collab_participants;
CREATE POLICY "Host manages participants insert"
  ON public.stream_collab_participants FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.live_streams ls
      WHERE ls.id = stream_id AND ls.seller_id = auth.uid()
    )
  );

-- Removal immediately removes the Calls session/track metadata as one database transaction.
CREATE OR REPLACE FUNCTION public.revoke_participant_cohost_track()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM public.stream_cohost_tracks
  WHERE stream_id = OLD.stream_id AND user_id = OLD.user_id;
  RETURN OLD;
END;
$$;
DROP TRIGGER IF EXISTS trg_revoke_participant_cohost_track ON public.stream_collab_participants;
CREATE TRIGGER trg_revoke_participant_cohost_track
  AFTER DELETE ON public.stream_collab_participants
  FOR EACH ROW EXECUTE FUNCTION public.revoke_participant_cohost_track();

DROP POLICY IF EXISTS "Users can update their own cohost track" ON public.stream_cohost_tracks;
CREATE POLICY "Users can update their own cohost track"
  ON public.stream_cohost_tracks FOR UPDATE TO authenticated
  USING (
    auth.uid() = user_id
    AND (
      EXISTS (SELECT 1 FROM public.live_streams ls WHERE ls.id = stream_id AND ls.seller_id = auth.uid())
      OR EXISTS (
        SELECT 1 FROM public.stream_collab_participants p
        WHERE p.stream_id = stream_cohost_tracks.stream_id AND p.user_id = auth.uid()
      )
    )
  )
  WITH CHECK (
    auth.uid() = user_id
    AND (
      EXISTS (SELECT 1 FROM public.live_streams ls WHERE ls.id = stream_id AND ls.seller_id = auth.uid())
      OR EXISTS (
        SELECT 1 FROM public.stream_collab_participants p
        WHERE p.stream_id = stream_cohost_tracks.stream_id AND p.user_id = auth.uid()
      )
    )
  );

-- Only hashes live in the owner-bound credential row. Raw 128-bit URL tokens never enter SQL.
ALTER TABLE public.live_stream_credentials ADD COLUMN IF NOT EXISTS phone_camera_token_hash text;
ALTER TABLE public.live_stream_credentials ADD COLUMN IF NOT EXISTS phone_camera_expires_at timestamptz;
ALTER TABLE public.live_stream_credentials ADD COLUMN IF NOT EXISTS phone_camera_revoked_at timestamptz;
COMMENT ON COLUMN public.live_stream_credentials.phone_camera_token_hash IS
  'SHA-256 hash of the host-created phone bearer token; owner-bound only, never the raw token.';

CREATE OR REPLACE FUNCTION public.start_phone_camera_session(_stream_id uuid, _token_hash text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_expires_at timestamptz := now() + interval '10 minutes';
BEGIN
  IF auth.uid() IS NULL OR _token_hash IS NULL OR _token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid phone camera session';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.live_streams
    WHERE id = _stream_id AND seller_id = auth.uid() AND status IN ('scheduled', 'live', 'paused')
  ) THEN
    RAISE EXCEPTION 'Only the host can create a phone camera session for an open stream';
  END IF;
  INSERT INTO public.live_stream_credentials (
    stream_id, phone_camera_token_hash, phone_camera_expires_at, phone_camera_revoked_at
  ) VALUES (_stream_id, lower(_token_hash), v_expires_at, NULL)
  ON CONFLICT (stream_id) DO UPDATE SET
    phone_camera_token_hash = EXCLUDED.phone_camera_token_hash,
    phone_camera_expires_at = EXCLUDED.phone_camera_expires_at,
    phone_camera_revoked_at = NULL;
  RETURN jsonb_build_object('allowed', true, 'expires_at', v_expires_at);
END;
$$;
REVOKE ALL ON FUNCTION public.start_phone_camera_session(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_phone_camera_session(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.authorize_phone_camera(_stream_id uuid, _token_hash text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_expires_at timestamptz;
BEGIN
  IF _token_hash IS NULL OR _token_hash !~ '^[0-9a-f]{64}$' THEN
    RETURN jsonb_build_object('allowed', false);
  END IF;
  SELECT c.phone_camera_expires_at INTO v_expires_at
  FROM public.live_stream_credentials c
  JOIN public.live_streams s ON s.id = c.stream_id
  WHERE c.stream_id = _stream_id
    AND c.phone_camera_token_hash = lower(_token_hash)
    AND c.phone_camera_revoked_at IS NULL
    AND c.phone_camera_expires_at > now()
    AND s.status = 'live'
    AND s.is_active = true;
  IF v_expires_at IS NULL THEN RETURN jsonb_build_object('allowed', false); END IF;
  RETURN jsonb_build_object('allowed', true, 'expires_at', v_expires_at);
END;
$$;
REVOKE ALL ON FUNCTION public.authorize_phone_camera(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.authorize_phone_camera(uuid, text) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.revoke_phone_camera_session(_stream_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.live_streams WHERE id = _stream_id AND seller_id = auth.uid()
  ) THEN RETURN false; END IF;
  UPDATE public.live_stream_credentials
  SET phone_camera_token_hash = NULL,
      phone_camera_expires_at = NULL,
      phone_camera_revoked_at = now()
  WHERE stream_id = _stream_id;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.revoke_phone_camera_session(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_phone_camera_session(uuid) TO authenticated, service_role;

-- Covers server shutdown, KO/direct owner updates, pause and inactive transitions consistently.
CREATE OR REPLACE FUNCTION public.cleanup_live_session_transients()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'ended' AND OLD.status IS DISTINCT FROM 'ended' THEN
    DELETE FROM public.stream_cohost_tracks WHERE stream_id = NEW.id;
  END IF;
  IF NEW.status <> 'live' OR NEW.is_active IS NOT TRUE THEN
    UPDATE public.live_stream_credentials
    SET phone_camera_token_hash = NULL,
        phone_camera_expires_at = NULL,
        phone_camera_revoked_at = now()
    WHERE stream_id = NEW.id
      AND (phone_camera_token_hash IS NOT NULL OR phone_camera_expires_at IS NOT NULL);
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_cleanup_live_session_transients ON public.live_streams;
CREATE TRIGGER trg_cleanup_live_session_transients
  AFTER UPDATE OF status, is_active ON public.live_streams
  FOR EACH ROW EXECUTE FUNCTION public.cleanup_live_session_transients();

COMMIT;
