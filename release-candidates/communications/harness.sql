-- Production-shaped stubs for the tables, policies and functions the candidate touches. Throwaway database only.
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth; CREATE SCHEMA storage;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA public, auth, storage TO anon, authenticated, service_role;
CREATE TABLE storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text, name text);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
GRANT INSERT, SELECT ON storage.objects TO authenticated;
CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$ SELECT (string_to_array(name, '/'))[1:cardinality(string_to_array(name, '/')) - 1] $$;
CREATE PUBLICATION supabase_realtime;

CREATE TYPE app_role AS ENUM ('admin','moderator','user','owner','support');
CREATE TABLE profiles (id uuid PRIMARY KEY, username text, created_at timestamptz NOT NULL DEFAULT now() - interval '30 days');
CREATE TABLE user_roles (user_id uuid, role app_role);
CREATE TABLE user_blocks (blocker_id uuid, blocked_id uuid, created_at timestamptz DEFAULT now());
CREATE TABLE message_requests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), sender_id uuid NOT NULL, sender_username text NOT NULL, recipient_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'pending', last_request_at timestamptz NOT NULL DEFAULT now(), created_at timestamptz NOT NULL DEFAULT now(), request_message text);
CREATE TABLE direct_messages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), sender_id uuid NOT NULL, sender_username text, recipient_id uuid NOT NULL,
  content text NOT NULL, read boolean DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE live_streams (id uuid PRIMARY KEY, seller_id uuid, chat_slow_mode_sec int DEFAULT 0);
CREATE TABLE stream_moderators (stream_id uuid, mod_user_id uuid);
CREATE TABLE chat_messages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), stream_id uuid NOT NULL, user_id uuid, username text, content text NOT NULL,
  is_system boolean DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(), is_announcement boolean DEFAULT false, is_hype boolean DEFAULT false, audience text NOT NULL DEFAULT 'public');
CREATE TABLE stream_chat_actions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), stream_id uuid, target_user_id uuid, target_username text, action text, by_user_id uuid,
  expires_at timestamptz, created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE TABLE orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid);
CREATE TABLE listings (id uuid PRIMARY KEY, seller_id uuid);
CREATE TABLE offers (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid);
CREATE TABLE user_reports (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), reporter_id uuid NOT NULL, reporter_username text NOT NULL, target_type text NOT NULL, target_id uuid,
  target_label text, category text NOT NULL, reason text NOT NULL, status text NOT NULL DEFAULT 'open', created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE notification_preferences (user_id uuid PRIMARY KEY, push_enabled boolean DEFAULT true);

CREATE FUNCTION has_role(_user_id uuid, _role app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$ SELECT EXISTS (SELECT 1 FROM user_roles WHERE user_id = _user_id AND role = _role) $$;
CREATE FUNCTION is_staff_member(_user_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$ SELECT EXISTS (SELECT 1 FROM user_roles WHERE user_id = _user_id AND role IN ('admin','owner','moderator','support')) $$;
CREATE FUNCTION security_actor_active() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$ SELECT auth.uid() IS NOT NULL $$;
CREATE FUNCTION is_stream_staff(_stream_id uuid, _user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT _user = auth.uid() AND EXISTS (SELECT 1 FROM live_streams s WHERE s.id = _stream_id AND (s.seller_id = _user OR EXISTS (SELECT 1 FROM stream_moderators m WHERE m.stream_id = s.id AND m.mod_user_id = _user))) $$;
CREATE FUNCTION can_see_mod_chat(_stream_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$ SELECT is_stream_staff(_stream_id, auth.uid()) OR is_staff_member(auth.uid()) $$;

-- The two live validation functions exactly as they are in production today.
CREATE FUNCTION chat_messages_validate() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _uid uuid := auth.uid(); _is_staff boolean; _recent int; _profile_username text;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  _is_staff := public.is_stream_staff(NEW.stream_id, _uid) OR public.has_role(_uid,'admin') OR public.has_role(_uid,'owner') OR public.has_role(_uid,'moderator');
  IF NOT _is_staff THEN
    NEW.user_id := _uid; NEW.is_system := false; NEW.is_announcement := false; NEW.is_hype := false;
    SELECT username INTO _profile_username FROM public.profiles WHERE id = _uid;
    IF _profile_username IS NULL THEN RAISE EXCEPTION 'Profile required to chat'; END IF;
    NEW.username := _profile_username;
  ELSE
    IF NEW.user_id IS NOT NULL AND NEW.user_id <> _uid THEN RAISE EXCEPTION 'Cannot post as another user'; END IF;
    IF NEW.user_id = _uid AND NOT NEW.is_system THEN
      SELECT username INTO _profile_username FROM public.profiles WHERE id = _uid;
      IF _profile_username IS NOT NULL THEN NEW.username := _profile_username; END IF;
    END IF;
  END IF;
  IF NEW.content IS NULL OR length(btrim(NEW.content)) = 0 OR length(NEW.content) > 500 THEN RAISE EXCEPTION 'Chat message must be 1..500 chars'; END IF;
  SELECT count(*) INTO _recent FROM public.chat_messages WHERE user_id = _uid AND stream_id = NEW.stream_id AND created_at > now() - interval '1 minute';
  IF _recent >= 30 THEN RAISE EXCEPTION 'Slow down — chat rate limit reached'; END IF;
  RETURN NEW;
END; $function$;
CREATE TRIGGER trg_chat_messages_validate BEFORE INSERT ON chat_messages FOR EACH ROW EXECUTE FUNCTION chat_messages_validate();
CREATE FUNCTION direct_messages_validate() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _uid uuid := auth.uid(); _recent int; _cu text := current_user;
BEGIN
  IF _cu IN ('postgres','supabase_admin','service_role','authenticator') AND current_setting('app.bypass_dm_check', true) = 'on' THEN RETURN NEW; END IF;
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NEW.sender_id <> _uid THEN RAISE EXCEPTION 'Sender mismatch'; END IF;
  IF NEW.recipient_id = _uid THEN RAISE EXCEPTION 'Cannot message yourself'; END IF;
  IF NEW.content IS NULL OR length(btrim(NEW.content)) = 0 OR length(NEW.content) > 2000 THEN RAISE EXCEPTION 'Message must be 1..2000 chars'; END IF;
  SELECT count(*) INTO _recent FROM public.direct_messages WHERE sender_id = _uid AND created_at > now() - interval '1 minute';
  IF _recent >= 60 THEN RAISE EXCEPTION 'Slow down — DM rate limit reached'; END IF;
  RETURN NEW;
END; $function$;
CREATE TRIGGER trg_direct_messages_validate BEFORE INSERT ON direct_messages FOR EACH ROW EXECUTE FUNCTION direct_messages_validate();

ALTER TABLE direct_messages ENABLE ROW LEVEL SECURITY; ALTER TABLE chat_messages ENABLE ROW LEVEL SECURITY; ALTER TABLE stream_chat_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE message_requests ENABLE ROW LEVEL SECURITY; ALTER TABLE user_blocks ENABLE ROW LEVEL SECURITY; ALTER TABLE user_reports ENABLE ROW LEVEL SECURITY; ALTER TABLE live_streams ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Auth users send DM" ON direct_messages FOR INSERT WITH CHECK (auth.uid() = sender_id);
CREATE POLICY "DM participants view" ON direct_messages FOR SELECT USING (auth.uid() = sender_id OR auth.uid() = recipient_id);
CREATE POLICY "Recipient marks read" ON direct_messages FOR UPDATE USING (auth.uid() = recipient_id);
CREATE POLICY "Chat reads" ON chat_messages FOR SELECT USING (CASE WHEN audience = 'public' THEN true WHEN auth.uid() IS NULL THEN false ELSE can_see_mod_chat(stream_id) END);
CREATE POLICY "Chat writes" ON chat_messages FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid() AND security_actor_active() AND (audience = 'public' OR can_see_mod_chat(stream_id)));
CREATE POLICY "Staff create chat actions" ON stream_chat_actions FOR INSERT WITH CHECK (auth.uid() = by_user_id AND is_stream_staff(stream_id, auth.uid()));
CREATE POLICY "Chat actions visible" ON stream_chat_actions FOR SELECT USING (true);
CREATE POLICY mr ON message_requests FOR ALL USING (auth.uid() IN (sender_id, recipient_id)) WITH CHECK (auth.uid() = sender_id);
CREATE POLICY ub ON user_blocks FOR ALL USING (auth.uid() = blocker_id) WITH CHECK (auth.uid() = blocker_id);
CREATE POLICY ur ON user_reports FOR INSERT WITH CHECK (auth.uid() = reporter_id);
CREATE POLICY ls ON live_streams FOR SELECT USING (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated; GRANT SELECT ON chat_messages, live_streams TO anon; GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;

-- Test helpers.
CREATE FUNCTION as_user(_id uuid) RETURNS void LANGUAGE plpgsql AS $$ BEGIN PERFORM set_config('request.jwt.claim.sub', _id::text, false); PERFORM set_config('role', 'authenticated', false); END $$;
CREATE FUNCTION as_admin() RETURNS void LANGUAGE plpgsql AS $$ BEGIN PERFORM set_config('role', 'none', false); PERFORM set_config('request.jwt.claim.sub', '', false); END $$;
CREATE FUNCTION expect_fail(_sql text, _label text) RETURNS void LANGUAGE plpgsql AS $$ DECLARE _ok boolean := false; BEGIN
  BEGIN EXECUTE _sql; EXCEPTION WHEN OTHERS THEN _ok := true; END;
  IF NOT _ok THEN RAISE EXCEPTION 'FAIL (was allowed): %', _label; END IF; RAISE NOTICE 'PASS refused: %', _label; END $$;
CREATE FUNCTION expect_ok(_sql text, _label text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN
  BEGIN EXECUTE _sql; EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'FAIL (was refused: %): %', SQLERRM, _label; END; RAISE NOTICE 'PASS allowed: %', _label; END $$;
CREATE FUNCTION expect(_cond boolean, _label text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN
  IF _cond IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: %', _label; END IF; RAISE NOTICE 'PASS: %', _label; END $$;
GRANT EXECUTE ON FUNCTION as_user(uuid), as_admin(), expect_fail(text, text), expect_ok(text, text), expect(boolean, text) TO PUBLIC;
