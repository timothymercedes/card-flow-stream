-- Production-shaped additions on top of the communications harness: the show audience columns, co-host tables and the three live functions (copied from the live database Dec 5 2026).
ALTER TABLE live_streams ADD COLUMN is_private boolean DEFAULT false, ADD COLUMN status text DEFAULT 'live', ADD COLUMN is_active boolean DEFAULT true;
CREATE TABLE stream_collab_participants (stream_id uuid, user_id uuid);
CREATE TABLE stream_collab_invites (stream_id uuid, host_id uuid, invitee_id uuid, status text);
CREATE TABLE stream_collab_join_requests (stream_id uuid, host_id uuid, requester_id uuid, status text);
ALTER TABLE stream_collab_participants ENABLE ROW LEVEL SECURITY; ALTER TABLE stream_collab_invites ENABLE ROW LEVEL SECURITY; ALTER TABLE stream_collab_join_requests ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE FUNCTION public.social_users_unblocked(_owner uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$ SELECT _owner=auth.uid() OR NOT EXISTS (SELECT 1 FROM public.user_blocks b WHERE (b.blocker_id=_owner AND b.blocked_id=auth.uid()) OR (b.blocker_id=auth.uid() AND b.blocked_id=_owner)) $function$;
CREATE OR REPLACE FUNCTION public.security_review_current_collaborator(_stream uuid, _viewer uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.live_streams s WHERE s.id = _stream AND s.status = 'live' AND s.is_active = true
      AND (s.seller_id = _viewer OR (
          EXISTS (SELECT 1 FROM public.stream_collab_participants p WHERE p.stream_id = s.id AND p.user_id = _viewer)
          AND (EXISTS (SELECT 1 FROM public.stream_collab_invites i WHERE i.stream_id = s.id AND i.host_id = s.seller_id AND i.invitee_id = _viewer AND i.status = 'accepted')
            OR EXISTS (SELECT 1 FROM public.stream_collab_join_requests j WHERE j.stream_id = s.id AND j.host_id = s.seller_id AND j.requester_id = _viewer AND j.status = 'accepted')))))
$function$;
CREATE OR REPLACE FUNCTION public.security_review_stream_can_read(_stream uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.live_streams s WHERE s.id = _stream AND public.social_users_unblocked(s.seller_id)
      AND (NOT coalesce(s.is_private,false) OR s.seller_id = auth.uid() OR public.security_review_current_collaborator(s.id,auth.uid())))
$function$;
REVOKE ALL ON FUNCTION public.security_review_current_collaborator(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.security_review_stream_can_read(uuid), public.social_users_unblocked(uuid) TO anon, authenticated;
-- Live grants: visitors may not run can_see_mod_chat (this is what keeps visitors out of every chat today).
REVOKE ALL ON FUNCTION public.can_see_mod_chat(uuid) FROM PUBLIC; GRANT EXECUTE ON FUNCTION public.can_see_mod_chat(uuid) TO authenticated, service_role;
GRANT SELECT ON message_reactions, stream_chat_actions TO anon;
CREATE FUNCTION as_visitor() RETURNS void LANGUAGE plpgsql AS $$ BEGIN PERFORM set_config('request.jwt.claim.sub', '', false); PERFORM set_config('role', 'anon', false); END $$;
GRANT EXECUTE ON FUNCTION as_visitor() TO PUBLIC;
-- People and shows.
INSERT INTO profiles (id, username) VALUES ('00000000-0000-0000-0000-0000000000b1','host'),('00000000-0000-0000-0000-0000000000b2','cohost'),('00000000-0000-0000-0000-0000000000b3','outsider'),
  ('00000000-0000-0000-0000-0000000000b4','invited_only'),('00000000-0000-0000-0000-0000000000b5','blocked'),('00000000-0000-0000-0000-0000000000b6','platform_admin');
INSERT INTO user_roles VALUES ('00000000-0000-0000-0000-0000000000b6','admin');
INSERT INTO live_streams (id, seller_id, chat_slow_mode_sec, is_private, status, is_active) VALUES
  ('30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000b1',0,true,'live',true),   -- private, live
  ('30000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-0000000000b1',0,false,'live',true),  -- public, live
  ('30000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-0000000000b1',0,true,'ended',false); -- private, ended
INSERT INTO stream_collab_participants VALUES ('30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000b2'),('30000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-0000000000b2');
INSERT INTO stream_collab_invites VALUES ('30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000b2','accepted'),
  ('30000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000b2','accepted'),
  ('30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000b4','pending');
INSERT INTO user_blocks VALUES ('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000b5');
