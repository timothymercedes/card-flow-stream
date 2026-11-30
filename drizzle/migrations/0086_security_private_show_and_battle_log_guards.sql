CREATE OR REPLACE FUNCTION public.security_review_current_collaborator(_stream uuid, _viewer uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT EXISTS (
    SELECT 1 FROM public.live_streams s
    WHERE s.id = _stream AND s.status = 'live' AND s.is_active = true
      AND (
        s.seller_id = _viewer
        OR (
          EXISTS (SELECT 1 FROM public.stream_collab_participants p WHERE p.stream_id = s.id AND p.user_id = _viewer)
          AND (
            EXISTS (SELECT 1 FROM public.stream_collab_invites i WHERE i.stream_id = s.id AND i.host_id = s.seller_id AND i.invitee_id = _viewer AND i.status = 'accepted')
            OR EXISTS (SELECT 1 FROM public.stream_collab_join_requests j WHERE j.stream_id = s.id AND j.host_id = s.seller_id AND j.requester_id = _viewer AND j.status = 'accepted')
          )
        )
      )
  )
$fn$;
REVOKE ALL ON FUNCTION public.security_review_current_collaborator(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.security_review_current_collaborator(uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.security_review_stream_can_read(_stream uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT EXISTS (
    SELECT 1 FROM public.live_streams s WHERE s.id = _stream
      AND public.social_users_unblocked(s.seller_id)
      AND (NOT coalesce(s.is_private,false) OR s.seller_id = auth.uid()
        OR public.security_review_current_collaborator(s.id,auth.uid()))
  )
$fn$;
REVOKE ALL ON FUNCTION public.security_review_stream_can_read(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.security_review_stream_can_read(uuid) TO anon, authenticated, service_role;
CREATE OR REPLACE FUNCTION public.security_review_current_publisher(_stream uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT public.security_review_current_collaborator(_stream,auth.uid())
$fn$;
REVOKE ALL ON FUNCTION public.security_review_current_publisher(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.security_review_current_publisher(uuid) TO authenticated,service_role;
CREATE POLICY "Review private stream audience" ON public.live_streams AS RESTRICTIVE FOR SELECT TO anon,authenticated
  USING (public.security_review_stream_can_read(id));
CREATE POLICY "Review private participant audience" ON public.stream_collab_participants AS RESTRICTIVE FOR SELECT TO anon,authenticated
  USING (public.security_review_stream_can_read(stream_id));
CREATE POLICY "Review private track audience" ON public.stream_cohost_tracks AS RESTRICTIVE FOR SELECT TO anon,authenticated
  USING (public.security_review_stream_can_read(stream_id));
CREATE POLICY "Review current track publisher" ON public.stream_cohost_tracks AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (public.security_review_current_publisher(stream_id));
CREATE POLICY "Review current track updates" ON public.stream_cohost_tracks AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (public.security_review_current_publisher(stream_id))
  WITH CHECK (public.security_review_current_publisher(stream_id));

CREATE OR REPLACE FUNCTION public.security_collab_revoke_on_withdraw()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE uid uuid; host uuid;
BEGIN
  IF OLD.status IS DISTINCT FROM 'accepted' THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.status = 'accepted'
    AND NEW.stream_id = OLD.stream_id AND NEW.host_id = OLD.host_id
    AND (to_jsonb(NEW)->>'invitee_id') IS NOT DISTINCT FROM (to_jsonb(OLD)->>'invitee_id')
    AND (to_jsonb(NEW)->>'requester_id') IS NOT DISTINCT FROM (to_jsonb(OLD)->>'requester_id') THEN RETURN NEW; END IF;
  uid := CASE WHEN TG_TABLE_NAME = 'stream_collab_invites' THEN (to_jsonb(OLD)->>'invitee_id')::uuid ELSE (to_jsonb(OLD)->>'requester_id')::uuid END;
  SELECT seller_id INTO host FROM public.live_streams WHERE id = OLD.stream_id FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM public.stream_collab_invites i WHERE i.stream_id = OLD.stream_id AND i.host_id = host AND i.invitee_id = uid AND i.status = 'accepted')
    AND NOT EXISTS (SELECT 1 FROM public.stream_collab_join_requests j WHERE j.stream_id = OLD.stream_id AND j.host_id = host AND j.requester_id = uid AND j.status = 'accepted') THEN
    DELETE FROM public.stream_cohost_tracks WHERE stream_id = OLD.stream_id AND user_id = uid;
    DELETE FROM public.stream_collab_participants WHERE stream_id = OLD.stream_id AND user_id = uid;
    UPDATE public.stream_moderators SET grant_source = 'revoked'
      WHERE stream_id = OLD.stream_id AND mod_user_id = uid AND grant_source IN ('collaboration','legacy_unverified');
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END
$fn$;
REVOKE ALL ON FUNCTION public.security_collab_revoke_on_withdraw() FROM PUBLIC, anon, authenticated;

REVOKE SELECT ON public.arena_battles FROM PUBLIC,anon,authenticated;
REVOKE SELECT (log) ON public.arena_battles FROM PUBLIC,anon,authenticated;
GRANT SELECT (id,challenger_id,opponent_id,challenger_companion_id,opponent_companion_id,winner_companion_id,status,season_id,created_at,battle_type,difficulty)
  ON public.arena_battles TO authenticated;
GRANT SELECT ON public.arena_battles TO service_role;