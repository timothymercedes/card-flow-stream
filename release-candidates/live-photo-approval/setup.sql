-- Isolated contracts: live chat_messages columns, live read/write rules (no browser UPDATE rule), live staff rule.
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
CREATE TABLE public.profiles(id uuid PRIMARY KEY,username text,active boolean DEFAULT true);
CREATE TABLE public.live_streams(id uuid PRIMARY KEY,seller_id uuid,status text);
CREATE TABLE public.stream_moderators(stream_id uuid,host_id uuid,mod_user_id uuid,grant_source text);
CREATE TABLE public.chat_messages(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),stream_id uuid NOT NULL,user_id uuid,username text NOT NULL,content text NOT NULL,
 is_system boolean NOT NULL DEFAULT false,created_at timestamptz NOT NULL DEFAULT now(),is_announcement boolean NOT NULL DEFAULT false,is_hype boolean NOT NULL DEFAULT false,
 audience text NOT NULL DEFAULT 'public',reply_to_id uuid,image_path text,deleted_at timestamptz,deleted_by uuid,pinned_at timestamptz,pinned_by uuid,safety_flag text);
ALTER TABLE chat_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY read_public ON chat_messages FOR SELECT TO anon,authenticated USING(audience='public');
CREATE POLICY write_own ON chat_messages FOR INSERT TO authenticated WITH CHECK(user_id=auth.uid());
GRANT USAGE ON SCHEMA public,auth TO anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE,DELETE ON chat_messages TO anon,authenticated; GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT SELECT ON live_streams,stream_moderators TO authenticated;
CREATE FUNCTION public.security_actor_active() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$SELECT EXISTS(SELECT 1 FROM profiles WHERE id=auth.uid() AND active)$$;
CREATE FUNCTION public.is_stream_staff(_stream uuid,_user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$SELECT _user=auth.uid() AND security_actor_active() AND EXISTS(SELECT 1 FROM live_streams s WHERE s.id=_stream AND (s.seller_id=_user OR EXISTS(SELECT 1 FROM stream_moderators m WHERE m.stream_id=s.id AND m.host_id=s.seller_id AND m.mod_user_id=_user AND m.grant_source='manual')))$$;
-- The live validation trigger, reduced to the parts this change meets: caller identity and moderation-only fields.
CREATE FUNCTION public.chat_messages_validate() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
 NEW.user_id:=auth.uid(); NEW.deleted_at:=NULL; NEW.pinned_at:=NULL; NEW.safety_flag:=NULL; RETURN NEW; END $$;
CREATE TRIGGER trg_chat_messages_validate BEFORE INSERT ON chat_messages FOR EACH ROW EXECUTE FUNCTION chat_messages_validate();
INSERT INTO profiles VALUES ('00000000-0000-0000-0000-000000000001','Host',true),('00000000-0000-0000-0000-000000000002','Member',true),('00000000-0000-0000-0000-000000000003','Mod',true),('00000000-0000-0000-0000-000000000004','SuspendedMod',false),('00000000-0000-0000-0000-000000000005','OtherHost',true);
INSERT INTO live_streams VALUES ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','live'),('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000005','live');
INSERT INTO stream_moderators VALUES('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003','manual'),('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000004','manual');
-- A photo and a text message posted before this change.
ALTER TABLE chat_messages DISABLE TRIGGER trg_chat_messages_validate;
INSERT INTO chat_messages(id,stream_id,user_id,username,content,image_path) VALUES
 ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','Member','old photo','live/x/y/oldphoto1'),
 ('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','Member','old text',NULL);
ALTER TABLE chat_messages ENABLE TRIGGER trg_chat_messages_validate;
CREATE TABLE before_change AS SELECT md5(string_agg(id::text||content||coalesce(image_path,''),',' ORDER BY id)) AS f FROM chat_messages;
