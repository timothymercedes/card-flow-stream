-- UNAPPLIED REVIEW ONLY. Requires separately approved 0072 first; never register automatically.
-- No user/media/chat/audit rows are deleted. No provider or bucket changes.
BEGIN;

DO $preflight$
DECLARE r record;
BEGIN
  IF to_regprocedure('public.security_actor_active()') IS NULL
    OR to_regprocedure('public.security_current_staff(public.app_role[])') IS NULL THEN
    RAISE EXCEPTION 'Apply approved security-eight prerequisite first';
  END IF;
  FOR r IN SELECT * FROM (VALUES
    ('stream_moderators','id'),('stream_moderators','host_id'),('stream_moderators','stream_id'),('stream_moderators','mod_user_id'),('stream_moderators','mod_username'),
    ('stream_collab_invites','stream_id'),('stream_collab_invites','host_id'),('stream_collab_invites','invitee_id'),('stream_collab_invites','status'),
    ('stream_collab_join_requests','stream_id'),('stream_collab_join_requests','host_id'),('stream_collab_join_requests','requester_id'),('stream_collab_join_requests','status'),
    ('stream_collab_participants','stream_id'),('stream_collab_participants','user_id'),('stream_mod_messages','stream_id'),('stream_mod_messages','user_id'),
    ('live_streams','id'),('live_streams','seller_id'),('community_post_likes','user_id'),('user_roles','user_id'),('user_roles','role'),
    ('listings','visibility'),('listings','auction_status'),('listings','seller_id'),('listings','expires_at')) AS required(tbl,col)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=r.tbl AND column_name=r.col) THEN
      RAISE EXCEPTION 'Missing second security prerequisite column';
    END IF;
  END LOOP;
  IF to_regprocedure('public.has_role(uuid,public.app_role)') IS NULL
    OR to_regprocedure('public.is_stream_staff(uuid,uuid)') IS NULL
    OR to_regprocedure('public.can_see_mod_chat(uuid)') IS NULL
    OR to_regprocedure('public.collab_invite_apply_accept()') IS NULL
    OR to_regprocedure('public.collab_join_request_apply_accept()') IS NULL THEN
    RAISE EXCEPTION 'Missing second security prerequisite function';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.user_roles'::regclass AND tgname='trg_protect_owner_role' AND NOT tgisinternal AND tgenabled <> 'D') THEN
    RAISE EXCEPTION 'Owner protection must be enabled';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects' AND policyname='Protected media must use authorization proxy' AND permissive='RESTRICTIVE')
    OR NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id='bazaar-media' AND NOT public) THEN
    RAISE EXCEPTION 'Prior private media proxy enforcement must be present';
  END IF;
  -- Collaboration rows whose stream was deleted grant nothing and are preserved untouched;
  -- any existing-stream mismatch still stops the batch.
  -- Ownership disagreements require investigation; do not repair or infer a rightful host.
  IF EXISTS (SELECT 1 FROM public.stream_moderators m LEFT JOIN public.live_streams s ON s.id=m.stream_id WHERE s.id IS NULL OR m.host_id IS DISTINCT FROM s.seller_id)
    OR EXISTS (SELECT 1 FROM public.stream_collab_invites i JOIN public.live_streams s ON s.id=i.stream_id WHERE i.host_id IS DISTINCT FROM s.seller_id)
    OR EXISTS (SELECT 1 FROM public.stream_collab_join_requests j JOIN public.live_streams s ON s.id=j.stream_id WHERE j.host_id IS DISTINCT FROM s.seller_id) THEN
    RAISE EXCEPTION 'Historical collaboration ownership needs review';
  END IF;
END;
$preflight$;

-- Existing policy/RPC callers using has_role must also lose privileged authority.
-- Raw role existence is retained separately inside hierarchy protection below.
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid,_role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles r JOIN auth.users u ON u.id=r.user_id
    WHERE r.user_id=_user_id AND r.role=_role AND u.deleted_at IS NULL
      AND (u.banned_until IS NULL OR u.banned_until <= now()))
    AND NOT public.is_user_suspended(_user_id);
$$;

-- Definers preserve protected target roles even if the target's account is inactive.
CREATE OR REPLACE FUNCTION public.admin_assign_role(_target_user uuid,_role public.app_role)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE _caller uuid := auth.uid();
BEGIN
  LOCK TABLE public.user_roles IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.user_suspensions IN SHARE MODE;
  PERFORM 1 FROM auth.users WHERE id=_caller FOR SHARE;
  IF NOT public.security_actor_active() THEN RAISE EXCEPTION 'Caller is not active'; END IF;
  IF _role='owner' OR EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=_target_user AND role='owner') THEN
    RAISE EXCEPTION 'Cannot modify owner roles';
  END IF;
  IF public.has_role(_caller,'owner') THEN NULL;
  ELSIF public.has_role(_caller,'admin') THEN
    IF _role='admin' OR EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=_target_user AND role='admin') THEN
      RAISE EXCEPTION 'Only the owner can modify administrators';
    END IF;
  ELSE RAISE EXCEPTION 'Insufficient permissions'; END IF;
  INSERT INTO public.user_roles(user_id,role) VALUES (_target_user,_role) ON CONFLICT(user_id,role) DO NOTHING;
END;
$$;
CREATE OR REPLACE FUNCTION public.admin_remove_role(_target_user uuid,_role public.app_role)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE _caller uuid := auth.uid();
BEGIN
  LOCK TABLE public.user_roles IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.user_suspensions IN SHARE MODE;
  PERFORM 1 FROM auth.users WHERE id=_caller FOR SHARE;
  IF NOT public.security_actor_active() THEN RAISE EXCEPTION 'Caller is not active'; END IF;
  IF _role='owner' OR EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=_target_user AND role='owner') THEN
    RAISE EXCEPTION 'Cannot modify owner roles';
  END IF;
  IF public.has_role(_caller,'owner') THEN NULL;
  ELSIF public.has_role(_caller,'admin') THEN
    IF _role='admin' OR EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=_target_user AND role='admin') THEN
      RAISE EXCEPTION 'Only the owner can modify administrators';
    END IF;
  ELSE RAISE EXCEPTION 'Insufficient permissions'; END IF;
  DELETE FROM public.user_roles WHERE user_id=_target_user AND role=_role;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_assign_role(uuid,public.app_role),public.admin_remove_role(uuid,public.app_role) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_assign_role(uuid,public.app_role),public.admin_remove_role(uuid,public.app_role) TO authenticated,service_role;

ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Role reads require active caller" ON public.user_roles;
CREATE POLICY "Role reads require active caller" ON public.user_roles AS RESTRICTIVE FOR SELECT TO authenticated
USING (public.security_actor_active());
-- Ordinary callers, including admins, mutate roles only through the hierarchy-checked RPCs.
DROP POLICY IF EXISTS "Role inserts require protected RPC" ON public.user_roles;
CREATE POLICY "Role inserts require protected RPC" ON public.user_roles AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (false);
DROP POLICY IF EXISTS "Role updates require protected RPC" ON public.user_roles;
CREATE POLICY "Role updates require protected RPC" ON public.user_roles AS RESTRICTIVE FOR UPDATE TO authenticated USING (false) WITH CHECK (false);
DROP POLICY IF EXISTS "Role deletes require protected RPC" ON public.user_roles;
CREATE POLICY "Role deletes require protected RPC" ON public.user_roles AS RESTRICTIVE FOR DELETE TO authenticated USING (false);

-- Public totals remain on community_posts.like_count; per-user rows are private.
ALTER TABLE public.community_post_likes ENABLE ROW LEVEL SECURITY;
REVOKE SELECT ON public.community_post_likes FROM PUBLIC,anon;
DO $columns$
DECLARE cols text;
BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute
    WHERE attrelid='public.community_post_likes'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE SELECT (%s) ON public.community_post_likes FROM PUBLIC,anon',cols);
END;
$columns$;
GRANT SELECT ON public.community_post_likes TO authenticated;
GRANT ALL ON public.community_post_likes TO service_role;
DROP POLICY IF EXISTS "Likes are viewable by everyone" ON public.community_post_likes;
DROP POLICY IF EXISTS "Users read own community likes" ON public.community_post_likes;
CREATE POLICY "Users read own community likes" ON public.community_post_likes FOR SELECT TO authenticated USING (auth.uid()=user_id);
DROP POLICY IF EXISTS "Community engagement requires owner" ON public.community_post_likes;
CREATE POLICY "Community engagement requires owner" ON public.community_post_likes AS RESTRICTIVE FOR ALL TO authenticated
USING (public.security_actor_active() AND auth.uid()=user_id)
WITH CHECK (public.security_actor_active() AND auth.uid()=user_id);

-- Old moderator rows have NO reliable grant provenance. Never guess that an
-- orphaned invite was a manual grant. Preserve all rows, fail closed unless a
-- current accepted relationship corroborates them, or the host reconfirms them.
ALTER TABLE public.stream_moderators ADD COLUMN IF NOT EXISTS grant_source text;
UPDATE public.stream_moderators SET grant_source='legacy_unverified' WHERE grant_source IS NULL;
ALTER TABLE public.stream_moderators ALTER COLUMN grant_source SET DEFAULT 'manual';
ALTER TABLE public.stream_moderators ALTER COLUMN grant_source SET NOT NULL;
DO $sources$
BEGIN
  IF EXISTS (SELECT 1 FROM public.stream_moderators WHERE grant_source NOT IN ('legacy_unverified','manual','collaboration')) THEN
    RAISE EXCEPTION 'Unknown moderator grant provenance';
  END IF;
END;
$sources$;

CREATE OR REPLACE FUNCTION public.is_stream_staff(_stream_id uuid,_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT _user=auth.uid() AND public.security_actor_active() AND EXISTS (
    SELECT 1 FROM public.live_streams s WHERE s.id=_stream_id AND (
      s.seller_id=_user OR EXISTS (
        SELECT 1 FROM public.stream_moderators m WHERE m.stream_id=s.id AND m.host_id=s.seller_id AND m.mod_user_id=_user
        AND (m.grant_source='manual' OR (
          m.grant_source IN ('collaboration','legacy_unverified')
          AND EXISTS (SELECT 1 FROM public.stream_collab_participants p WHERE p.stream_id=s.id AND p.user_id=_user)
          AND (EXISTS (SELECT 1 FROM public.stream_collab_invites i WHERE i.stream_id=s.id AND i.host_id=s.seller_id AND i.invitee_id=_user AND i.status='accepted')
            OR EXISTS (SELECT 1 FROM public.stream_collab_join_requests j WHERE j.stream_id=s.id AND j.host_id=s.seller_id AND j.requester_id=_user AND j.status='accepted'))
        )))));
$$;
REVOKE ALL ON FUNCTION public.is_stream_staff(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.is_stream_staff(uuid,uuid) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.can_see_mod_chat(_stream_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT public.security_actor_active() AND (
    EXISTS (SELECT 1 FROM public.live_streams s WHERE s.id=_stream_id AND s.seller_id=auth.uid())
    OR public.security_current_staff(ARRAY['owner','admin','moderator']::public.app_role[]));
$$;
REVOKE ALL ON FUNCTION public.can_see_mod_chat(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.can_see_mod_chat(uuid) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.reconfirm_stream_moderator(_moderator_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF NOT public.security_actor_active() THEN RAISE EXCEPTION 'Caller is not active'; END IF;
  UPDATE public.stream_moderators m SET grant_source='manual'
    FROM public.live_streams s WHERE m.id=_moderator_id AND s.id=m.stream_id AND s.seller_id=auth.uid() AND m.host_id=s.seller_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Stream owner required'; END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.reconfirm_stream_moderator(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.reconfirm_stream_moderator(uuid) TO authenticated,service_role;

-- Protect grant provenance: clients cannot mutate it into a manual grant.
DROP POLICY IF EXISTS "Moderator updates require reconfirm RPC" ON public.stream_moderators;
CREATE POLICY "Moderator updates require reconfirm RPC" ON public.stream_moderators AS RESTRICTIVE FOR UPDATE TO authenticated USING (false) WITH CHECK (false);
DROP POLICY IF EXISTS "Moderator insert requires active host" ON public.stream_moderators;
CREATE POLICY "Moderator insert requires active host" ON public.stream_moderators AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (public.security_actor_active() AND grant_source='manual' AND host_id=auth.uid()
  AND EXISTS (SELECT 1 FROM public.live_streams s WHERE s.id=stream_id AND s.seller_id=auth.uid()));

-- A removed collaborator must not recreate their own participant row to revive
-- an old accepted invitation. Acceptance triggers insert as the table owner;
-- ordinary manual participant insertion is host-only.
DROP POLICY IF EXISTS "Participant inserts require active host" ON public.stream_collab_participants;
CREATE POLICY "Participant inserts require active host" ON public.stream_collab_participants AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (public.security_actor_active() AND EXISTS (
  SELECT 1 FROM public.live_streams s WHERE s.id=stream_id AND s.seller_id=auth.uid()));

CREATE OR REPLACE FUNCTION public.collab_invite_apply_accept()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE av text;
BEGIN
  IF NEW.status='accepted' AND OLD.status IS DISTINCT FROM 'accepted' THEN
    INSERT INTO public.stream_moderators(stream_id,host_id,mod_user_id,mod_username,grant_source)
    VALUES(NEW.stream_id,NEW.host_id,NEW.invitee_id,NEW.invitee_username,'collaboration') ON CONFLICT DO NOTHING;
    SELECT avatar_url INTO av FROM public.profiles WHERE id=NEW.invitee_id;
    INSERT INTO public.stream_collab_participants(stream_id,user_id,username,avatar_url)
    VALUES(NEW.stream_id,NEW.invitee_id,NEW.invitee_username,av) ON CONFLICT DO NOTHING;
    NEW.responded_at:=now();
  ELSIF NEW.status='declined' AND OLD.status IS DISTINCT FROM 'declined' THEN NEW.responded_at:=now(); END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE FUNCTION public.collab_join_request_apply_accept()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF NEW.status='accepted' AND OLD.status IS DISTINCT FROM 'accepted' THEN
    INSERT INTO public.stream_moderators(stream_id,host_id,mod_user_id,mod_username,grant_source)
    VALUES(NEW.stream_id,NEW.host_id,NEW.requester_id,NEW.requester_username,'collaboration') ON CONFLICT DO NOTHING;
    INSERT INTO public.stream_collab_participants(stream_id,user_id,username,avatar_url)
    VALUES(NEW.stream_id,NEW.requester_id,NEW.requester_username,NEW.requester_avatar_url) ON CONFLICT DO NOTHING;
    NEW.responded_at:=now();
  ELSIF NEW.status='declined' AND OLD.status IS DISTINCT FROM 'declined' THEN NEW.responded_at:=now(); END IF;
  RETURN NEW;
END;
$$;
-- Cover any historical trigger still referring to the older promotion helper.
CREATE OR REPLACE FUNCTION public.collab_invite_promote_to_mod()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF NEW.status='accepted' AND OLD.status IS DISTINCT FROM 'accepted' THEN
    INSERT INTO public.stream_moderators(stream_id,host_id,mod_user_id,mod_username,grant_source)
    VALUES(NEW.stream_id,NEW.host_id,NEW.invitee_id,NEW.invitee_username,'collaboration') ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

-- Invitees must not retarget invitations/requests to a different stream or host.
CREATE OR REPLACE FUNCTION public.security_collab_identity_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF NOT public.security_actor_active() THEN RAISE EXCEPTION 'Caller is not active'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.live_streams s WHERE s.id=NEW.stream_id AND s.seller_id=NEW.host_id) THEN
    RAISE EXCEPTION 'Collaboration owner mismatch';
  END IF;
  IF TG_OP='INSERT' AND NEW.status<>'pending' THEN RAISE EXCEPTION 'Collaboration must start pending'; END IF;
  IF TG_OP='UPDATE' AND (NEW.id IS DISTINCT FROM OLD.id OR NEW.stream_id IS DISTINCT FROM OLD.stream_id OR NEW.host_id IS DISTINCT FROM OLD.host_id
    OR (to_jsonb(NEW)->>'invitee_id') IS DISTINCT FROM (to_jsonb(OLD)->>'invitee_id')
    OR (to_jsonb(NEW)->>'requester_id') IS DISTINCT FROM (to_jsonb(OLD)->>'requester_id')) THEN
    RAISE EXCEPTION 'Collaboration identity is immutable';
  END IF;
  IF TG_OP='UPDATE' AND TG_TABLE_NAME='stream_collab_invites' AND auth.uid()<>NEW.host_id
    AND (OLD.status<>'pending' OR NEW.status NOT IN ('accepted','declined')) THEN
    RAISE EXCEPTION 'Only the host can renew a collaboration invitation';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.security_collab_identity_guard() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS a_security_collab_identity ON public.stream_collab_invites;
CREATE TRIGGER a_security_collab_identity BEFORE INSERT OR UPDATE ON public.stream_collab_invites FOR EACH ROW EXECUTE FUNCTION public.security_collab_identity_guard();
DROP TRIGGER IF EXISTS a_security_collab_identity ON public.stream_collab_join_requests;
CREATE TRIGGER a_security_collab_identity BEFORE INSERT OR UPDATE ON public.stream_collab_join_requests FOR EACH ROW EXECUTE FUNCTION public.security_collab_identity_guard();

ALTER TABLE public.stream_mod_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.stream_mod_messages FROM PUBLIC,anon;
GRANT SELECT,INSERT ON public.stream_mod_messages TO authenticated;
GRANT ALL ON public.stream_mod_messages TO service_role;
DROP POLICY IF EXISTS "Mod chat requires fresh stream grant" ON public.stream_mod_messages;
CREATE POLICY "Mod chat requires fresh stream grant" ON public.stream_mod_messages AS RESTRICTIVE FOR ALL TO authenticated
USING (public.is_stream_staff(stream_id,auth.uid()))
WITH CHECK (user_id=auth.uid() AND public.is_stream_staff(stream_id,auth.uid()));

DO $verify$
BEGIN
  IF has_table_privilege('anon','public.community_post_likes','SELECT') OR has_any_column_privilege('anon','public.community_post_likes','SELECT')
    OR has_table_privilege('anon','public.stream_mod_messages','SELECT') THEN RAISE EXCEPTION 'Private engagement/chat grant reconciliation failed'; END IF;
  IF EXISTS (SELECT 1 FROM public.stream_moderators WHERE grant_source IS NULL OR grant_source NOT IN ('manual','collaboration','legacy_unverified')) THEN
    RAISE EXCEPTION 'Moderator provenance reconciliation failed';
  END IF;
END;
$verify$;
COMMIT;