-- Throwaway database only. Tables carry the live columns these steps read or write (read from the live database
-- Dec 11 2026); members and rows are invented.
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth; GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
CREATE TABLE auth.users (id uuid PRIMARY KEY, deleted_at timestamptz, banned_until timestamptz);
GRANT SELECT ON auth.users TO service_role;
CREATE TYPE public.app_role AS ENUM ('owner','admin','moderator','support','seller','user');
CREATE TABLE public.profiles (id uuid PRIMARY KEY, username text, avatar_url text);
CREATE TABLE public.user_roles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, role app_role NOT NULL, created_at timestamptz DEFAULT now(), UNIQUE (user_id, role));
CREATE TABLE public.user_suspensions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, username text, type text, reason text, by_admin_id uuid, expires_at timestamptz, active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.user_blocks (blocker_id uuid NOT NULL, blocked_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (blocker_id, blocked_id));
CREATE TABLE public.follows (follower_id uuid NOT NULL, followee_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (follower_id, followee_id));
CREATE TABLE public.notification_preferences (user_id uuid PRIMARY KEY, push_enabled boolean NOT NULL DEFAULT true, inapp_enabled boolean NOT NULL DEFAULT true, email_enabled boolean NOT NULL DEFAULT true,
  cat_live boolean NOT NULL DEFAULT true, cat_bids boolean NOT NULL DEFAULT true, cat_orders boolean NOT NULL DEFAULT true, cat_social boolean NOT NULL DEFAULT true, cat_seller boolean NOT NULL DEFAULT true, cat_system boolean NOT NULL DEFAULT true,
  quiet_start time, quiet_end time, timezone text NOT NULL DEFAULT 'UTC');
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, type text NOT NULL, body text NOT NULL, link text, read boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(), sender_id uuid);
CREATE TABLE public.moderation_reports (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), reporter_id uuid, subject_user_id uuid, category text, description text, status text NOT NULL DEFAULT 'open', created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.user_reports (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), reporter_id uuid, reason text, status text NOT NULL DEFAULT 'open');
CREATE TABLE public.support_tickets (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, subject text, status text NOT NULL DEFAULT 'open');
CREATE TABLE public.admin_action_log (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), admin_id uuid NOT NULL, action text NOT NULL, target_table text, target_id text, subject_user_id uuid, reason text, before_state jsonb, after_state jsonb, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.username_history (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, old_username text, new_username text, changed_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.staff_auth_unlocks (user_id uuid NOT NULL, session_id text NOT NULL, unlocked_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL DEFAULT now() + interval '8 hours');
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated; GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
\ir live-functions.sql
CREATE TRIGGER trg_notifications_validate BEFORE INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION notifications_validate_insert();
CREATE TRIGGER trg_new_follower_notify AFTER INSERT ON public.follows FOR EACH ROW EXECUTE FUNCTION notify_new_follower();
CREATE TRIGGER trg_user_blocks_protect_admins BEFORE INSERT ON public.user_blocks FOR EACH ROW EXECUTE FUNCTION user_blocks_protect_admins();
CREATE TRIGGER trg_protect_owner_role BEFORE UPDATE OR DELETE ON public.user_roles FOR EACH ROW EXECUTE FUNCTION protect_owner_role();

-- People: O owner, A and B administrators, M moderator, S support, m1..m3 members (m3 muted every notice).
INSERT INTO auth.users (id) SELECT ('00000000-0000-0000-0000-0000000000' || x)::uuid FROM unnest(ARRAY['01','0a','0b','0c','0d','11','12','13']) x;
INSERT INTO profiles (id, username) VALUES ('00000000-0000-0000-0000-000000000001','owner'),('00000000-0000-0000-0000-00000000000a','admin_a'),('00000000-0000-0000-0000-00000000000b','admin_b'),
 ('00000000-0000-0000-0000-00000000000c','mod_m'),('00000000-0000-0000-0000-00000000000d','support_s'),('00000000-0000-0000-0000-000000000011','member1'),('00000000-0000-0000-0000-000000000012','member2'),('00000000-0000-0000-0000-000000000013','member3');
INSERT INTO user_roles (user_id, role) VALUES ('00000000-0000-0000-0000-000000000001','owner'),('00000000-0000-0000-0000-00000000000a','admin'),('00000000-0000-0000-0000-00000000000b','admin'),
 ('00000000-0000-0000-0000-00000000000c','moderator'),('00000000-0000-0000-0000-00000000000d','support');
INSERT INTO notification_preferences (user_id, inapp_enabled, cat_system) VALUES ('00000000-0000-0000-0000-000000000011', true, true), ('00000000-0000-0000-0000-000000000012', true, true), ('00000000-0000-0000-0000-000000000013', false, false);
INSERT INTO follows (follower_id, followee_id) VALUES ('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-000000000011'), ('00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000011');
DELETE FROM notifications;
INSERT INTO moderation_reports (id, reporter_id, subject_user_id, category) VALUES ('00000000-0000-0000-0000-00000000aaa1','00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000011','spam');
INSERT INTO support_tickets (id, user_id, subject) VALUES ('00000000-0000-0000-0000-00000000aaa2','00000000-0000-0000-0000-000000000011','help');
INSERT INTO username_history (id, user_id, old_username, new_username) VALUES ('00000000-0000-0000-0000-00000000aaa3','00000000-0000-0000-0000-000000000011','old1','member1');
INSERT INTO staff_auth_unlocks (user_id, session_id) VALUES ('00000000-0000-0000-0000-00000000000b','s-b'), ('00000000-0000-0000-0000-00000000000c','s-m'), ('00000000-0000-0000-0000-00000000000a','s-a');

CREATE TABLE t_results (n serial PRIMARY KEY, name text, ok boolean, got text);
-- Runs one statement as a signed-in member (or as the server when _uid is null) and compares its single text result; 'ERROR' expects a refusal.
CREATE FUNCTION t(_name text, _uid uuid, _sql text, _want text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE _got text;
BEGIN
  BEGIN
    IF _uid IS NULL THEN PERFORM set_config('request.jwt.claim.sub', '', true); SET LOCAL ROLE service_role;
    ELSE PERFORM set_config('request.jwt.claim.sub', _uid::text, true); SET LOCAL ROLE authenticated; END IF;
    EXECUTE 'select (' || _sql || ')::text' INTO _got;
  EXCEPTION WHEN OTHERS THEN _got := 'ERROR'; END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.sub', '', true);
  INSERT INTO t_results (name, ok, got) VALUES (_name, _got IS NOT DISTINCT FROM _want, _got);
END $$;
CREATE FUNCTION run_as(_uid uuid, _sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE _n bigint;
BEGIN
  IF _uid IS NULL THEN SET LOCAL ROLE service_role; ELSE PERFORM set_config('request.jwt.claim.sub', _uid::text, true); SET LOCAL ROLE authenticated; END IF;
  EXECUTE _sql; GET DIAGNOSTICS _n = ROW_COUNT; RESET ROLE; PERFORM set_config('request.jwt.claim.sub', '', true); RETURN _n::text;
EXCEPTION WHEN OTHERS THEN RESET ROLE; PERFORM set_config('request.jwt.claim.sub', '', true); RETURN 'ERROR';
END $$;
GRANT ALL ON t_results TO authenticated, service_role; GRANT USAGE ON SEQUENCE t_results_n_seq TO authenticated, service_role;
