-- Added on top of the management-access rehearsal base (which already carries the live role, suspension and notice steps
-- and, since Dec 11 2026, the applied management-access package).
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT jsonb_build_object('session_id', nullif(current_setting('test.session', true), '')) $$;
GRANT EXECUTE ON FUNCTION auth.jwt() TO anon, authenticated, service_role;
CREATE TABLE public.platform_accounts (key text PRIMARY KEY, user_id uuid NOT NULL);
CREATE TABLE public.staff_auth_codes (user_id uuid PRIMARY KEY, code_hash text, set_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.staff_auth_unlocks ADD CONSTRAINT staff_auth_unlocks_key UNIQUE (user_id, session_id);
\ir live-functions.sql
-- A stand-in for every "visible unless blocked" table: the live policies call social_users_unblocked(owner) exactly like this.
CREATE TABLE public.posts_t (id serial PRIMARY KEY, user_id uuid NOT NULL, private boolean NOT NULL DEFAULT false);
ALTER TABLE public.posts_t ENABLE ROW LEVEL SECURITY;
CREATE POLICY "visible unless blocked" ON public.posts_t FOR SELECT TO authenticated USING (public.social_users_unblocked(user_id) AND (NOT private OR user_id = auth.uid()));
GRANT SELECT ON public.posts_t, public.platform_accounts TO authenticated; GRANT ALL ON public.posts_t, public.platform_accounts, public.staff_auth_codes TO service_role;
ALTER TABLE public.user_blocks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own blocks" ON public.user_blocks FOR ALL TO authenticated USING (auth.uid() = blocker_id) WITH CHECK (auth.uid() = blocker_id);
INSERT INTO auth.users (id) VALUES ('00000000-0000-0000-0000-0000000000ff'); INSERT INTO profiles (id, username) VALUES ('00000000-0000-0000-0000-0000000000ff','pullbidlive');
INSERT INTO platform_accounts VALUES ('official','00000000-0000-0000-0000-0000000000ff');
DELETE FROM user_blocks; DELETE FROM user_suspensions; DELETE FROM staff_auth_unlocks; DELETE FROM notifications;
INSERT INTO staff_auth_codes (user_id, code_hash) SELECT user_id, 'x' FROM user_roles WHERE role::text IN ('owner','admin','moderator','support');
INSERT INTO staff_auth_unlocks (user_id, session_id) VALUES ('00000000-0000-0000-0000-00000000000a','work-a'), ('00000000-0000-0000-0000-00000000000c','work-m'), ('00000000-0000-0000-0000-000000000012','fake');
INSERT INTO posts_t (user_id, private) VALUES ('00000000-0000-0000-0000-000000000011', false), ('00000000-0000-0000-0000-000000000011', true), ('00000000-0000-0000-0000-00000000000a', false), ('00000000-0000-0000-0000-0000000000ff', false), ('00000000-0000-0000-0000-000000000013', false);
