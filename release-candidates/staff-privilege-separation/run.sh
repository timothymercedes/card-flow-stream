#!/usr/bin/env bash
# Rehearses the staff privilege separation on a throwaway local Postgres. Recreates the live rules and the live access step
# (live-staff_access_open.sql, read from the live database Dec 17 2026), applies apply.sql, tests every role, then proves rollback.sql.
set -euo pipefail
export PATH=/nix/store/g34jfcy2rxdyiikz77hvcl8a9z4bnvj2-postgresql-17.12/bin:$PATH
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then
 W=$(mktemp -d); cp "$HERE"/*.sql "$HERE/run.sh" "$W/"; chown -R 1000:1000 "$W"; chmod 755 "$W"
 exec setpriv --reuid=1000 --regid=1000 --clear-groups bash "$W/run.sh"
fi
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
P="psql -X -h $D -U postgres -d postgres -q -v ON_ERROR_STOP=1"
$P <<'SQL'
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS; CREATE SCHEMA auth; CREATE SCHEMA private;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT jsonb_build_object('session_id', nullif(current_setting('test.sid', true), '')) $$;
GRANT USAGE ON SCHEMA auth, public, private TO authenticated, anon, service_role;
CREATE TYPE public.app_role AS ENUM ('admin','moderator','user','owner','support');
CREATE TABLE public.user_roles(user_id uuid, role public.app_role);
CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=_user_id AND role=_role) $$;
CREATE FUNCTION public.staff_auth_role(_u uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT role::text FROM public.user_roles WHERE user_id=_u AND role <> 'user' LIMIT 1 $$;
CREATE FUNCTION public.staff_auth_code_valid(_u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE TABLE public.staff_auth_unlocks(user_id uuid, session_id text, expires_at timestamptz);
CREATE TABLE public.deactivated(user_id uuid);
CREATE FUNCTION private.account_is_deactivated(_u uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT EXISTS(SELECT 1 FROM public.deactivated WHERE user_id=_u) $$;
CREATE FUNCTION public.security_actor_active() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT auth.uid() IS NOT NULL AND NOT private.account_is_deactivated(auth.uid()) $$;
CREATE FUNCTION public.staff_code_unlocked() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT auth.uid() IS NOT NULL AND public.staff_auth_role(auth.uid()) IS NOT NULL AND public.staff_auth_code_valid(auth.uid())
    AND EXISTS (SELECT 1 FROM public.staff_auth_unlocks u WHERE u.user_id = auth.uid() AND u.session_id = auth.jwt()->>'session_id' AND u.expires_at > now()) $$;
CREATE FUNCTION public.staff_access_role_allowed(_category text, _role text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN _role IS NULL THEN false WHEN _category = 'private_profile' THEN _role IN ('owner','admin','moderator','support') ELSE _role IN ('owner','admin') END $$;
CREATE FUNCTION public.staff_access_minutes() RETURNS integer LANGUAGE sql IMMUTABLE AS $$ SELECT 30 $$;
CREATE TABLE public.staff_access_sessions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), staff_id uuid, staff_username text, staff_role text, category text, target_user_id uuid, target_username text, target_ref text, reason text, outcome text, deny_reason text, auth_session_id text, granted_at timestamptz DEFAULT now(), ended_at timestamptz, end_reason text);
CREATE TABLE public.profiles(id uuid PRIMARY KEY, username text, phone text);
CREATE TABLE public.posts(id int PRIMARY KEY, user_id uuid, caption text);
CREATE TABLE public.stories(id int PRIMARY KEY, user_id uuid);
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY; ALTER TABLE posts ENABLE ROW LEVEL SECURITY; ALTER TABLE stories ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON profiles, posts, stories TO authenticated, anon;
-- the live rules, as read from the live database
CREATE POLICY "Owner reads own profile" ON profiles FOR SELECT USING (auth.uid() = id);
CREATE POLICY "Admins read profiles" ON profiles AS PERMISSIVE FOR SELECT TO authenticated USING (((( SELECT has_role(( SELECT auth.uid() AS uid), 'admin'::app_role) AS has_role) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'owner'::app_role) AS has_role)) AND ( SELECT staff_code_unlocked() AS staff_code_unlocked) AND ( SELECT security_actor_active() AS security_actor_active)));
CREATE POLICY "visible" ON posts FOR SELECT USING (true); CREATE POLICY "visible" ON stories FOR SELECT USING (true);
CREATE POLICY "Deactivated accounts are hidden" ON posts AS RESTRICTIVE FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) OR (NOT private.account_is_deactivated(user_id)) OR has_role(( SELECT auth.uid() AS uid), 'admin'::app_role) OR has_role(( SELECT auth.uid() AS uid), 'owner'::app_role)));
CREATE POLICY "Deactivated accounts are hidden" ON stories AS RESTRICTIVE FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) OR (NOT private.account_is_deactivated(user_id)) OR has_role(( SELECT auth.uid() AS uid), 'admin'::app_role) OR has_role(( SELECT auth.uid() AS uid), 'owner'::app_role)));
INSERT INTO user_roles VALUES ('00000000-0000-4000-8000-00000000000a','owner'),('00000000-0000-4000-8000-00000000000b','admin'),('00000000-0000-4000-8000-00000000000c','moderator'),('00000000-0000-4000-8000-00000000000d','support');
INSERT INTO profiles VALUES ('00000000-0000-4000-8000-00000000000a','owner','1'),('00000000-0000-4000-8000-00000000000b','admin','2'),('00000000-0000-4000-8000-00000000000c','mod','3'),('00000000-0000-4000-8000-00000000000d','support','4'),('00000000-0000-4000-8000-00000000000e','member','5'),('00000000-0000-4000-8000-00000000000f','gone','6');
INSERT INTO deactivated VALUES ('00000000-0000-4000-8000-00000000000f');
INSERT INTO posts VALUES (1,'00000000-0000-4000-8000-00000000000e','active'),(2,'00000000-0000-4000-8000-00000000000f','deactivated');
INSERT INTO stories VALUES (1,'00000000-0000-4000-8000-00000000000e'),(2,'00000000-0000-4000-8000-00000000000f');
INSERT INTO staff_auth_unlocks SELECT user_id, 's-'||role, now() + interval '1 hour' FROM user_roles;
SQL
$P -f "$HERE/live-staff_access_open.sql"
FP="SELECT md5(string_agg(polrelid::regclass::text||polname||pg_get_expr(polqual,polrelid), ',' ORDER BY polrelid::regclass::text, polname)) || md5(pg_get_functiondef('public.staff_access_open(text,uuid,text,text)'::regprocedure)) FROM pg_policy"
BEFORE=$($P -Atc "$FP")
$P --single-transaction -f "$HERE/apply.sql"; $P --single-transaction -f "$HERE/apply.sql"
echo "PASS applying twice is harmless"
# see(role-letter, unlocked?, portal?) -> "profiles/posts/stories" counts as that person
$P <<'SQL'
CREATE TABLE t_results(n serial, name text, ok boolean);
GRANT ALL ON t_results, t_results_n_seq TO authenticated; GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated; GRANT ALL ON staff_access_sessions TO authenticated;
CREATE FUNCTION t_see(_who text, _sid text, _portal boolean) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE r text;
BEGIN
  PERFORM set_config('test.uid', '00000000-0000-4000-8000-00000000000'||_who, true), set_config('test.sid', coalesce(_sid,''), true),
          set_config('request.headers', CASE WHEN _portal THEN '{"x-pb-staff-portal":"1"}' ELSE '{"x-client-info":"web"}' END, true);
  SET LOCAL ROLE authenticated;
  SELECT (SELECT count(*) FROM profiles)||'/'||(SELECT count(*) FROM posts)||'/'||(SELECT count(*) FROM stories) INTO r;
  RESET ROLE; RETURN r;
END $f$;
CREATE FUNCTION t_open(_who text, _sid text, _cat text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE j jsonb;
BEGIN
  PERFORM set_config('test.uid', '00000000-0000-4000-8000-00000000000'||_who, true), set_config('test.sid', coalesce(_sid,''), true);
  j := staff_access_open(_cat, '00000000-0000-4000-8000-00000000000e', 'member', 'Report 1234 about a listing photo');
  RETURN CASE WHEN (j->>'ok')::boolean THEN 'granted' ELSE j->>'reason' END;
END $f$;
CREATE PROCEDURE t(_name text, _got text, _want text) LANGUAGE sql AS $$ INSERT INTO t_results(name, ok) VALUES (_name || ' -> ' || _got, _got = _want) $$;
-- Ordinary browsing (no portal mark), staff code unlocked in the same sign-in: every role sees what a member sees.
CALL t('member, regular site', t_see('e','', false), '1/1/1');
CALL t('Owner, code unlocked, regular site', t_see('a','s-owner', false), '1/1/1');
CALL t('Admin, code unlocked, regular site', t_see('b','s-admin', false), '1/1/1');
CALL t('Moderator, code unlocked, regular site', t_see('c','s-moderator', false), '1/1/1');
CALL t('Support, code unlocked, regular site', t_see('d','s-support', false), '1/1/1');
-- Staff Portal, code unlocked: Owner and Admin keep full access; Moderator and Support never had these two rules.
CALL t('Owner, code unlocked, Staff Portal', t_see('a','s-owner', true), '6/2/2');
CALL t('Admin, code unlocked, Staff Portal', t_see('b','s-admin', true), '6/2/2');
CALL t('Moderator, code unlocked, Staff Portal', t_see('c','s-moderator', true), '1/1/1');
CALL t('Support, code unlocked, Staff Portal', t_see('d','s-support', true), '1/1/1');
-- The portal mark alone is worth nothing: no code, or not staff.
CALL t('Owner, portal mark but code NOT unlocked', t_see('a','other-session', true), '1/1/1');
CALL t('Admin, portal mark but code NOT unlocked', t_see('b','', true), '1/1/1');
CALL t('member sending the portal mark', t_see('e','s-owner', true), '1/1/1');
CALL t('deactivated member still sees own post and Story', t_see('f','', false), '1/2/2');
-- Opening restricted sections: the database step itself now needs the code.
CALL t('Owner opens private profile without code', t_open('a','other-session','private_profile'), 'staff_code_required');
CALL t('Admin opens private profile without code', t_open('b','other-session','private_profile'), 'staff_code_required');
CALL t('Moderator opens private profile without code', t_open('c','other-session','private_profile'), 'staff_code_required');
CALL t('Support opens private profile without code', t_open('d','other-session','private_profile'), 'staff_code_required');
CALL t('Admin opens message review without code', t_open('b','other-session','message_review'), 'staff_code_required');
CALL t('Owner opens private profile with code', t_open('a','s-owner','private_profile'), 'granted');
CALL t('Admin opens private profile with code', t_open('b','s-admin','private_profile'), 'granted');
CALL t('Moderator opens private profile with code', t_open('c','s-moderator','private_profile'), 'granted');
CALL t('Support opens private profile with code', t_open('d','s-support','private_profile'), 'granted');
CALL t('Admin opens Content Archive with code', t_open('b','s-admin','content_archive'), 'granted');
CALL t('Moderator refused Content Archive (role rule kept)', t_open('c','s-moderator','content_archive'), 'role_not_permitted');
CALL t('member refused', t_open('e','s-owner','private_profile'), 'not_staff');
SELECT set_config('test.uid','00000000-0000-4000-8000-00000000000a', false), set_config('test.sid','s-owner', false) \g /dev/null
CALL t('short reason still refused', (staff_access_open('private_profile','00000000-0000-4000-8000-00000000000e','member','x')->>'reason'), 'reason_not_meaningful');
INSERT INTO t_results(name, ok) SELECT 'every refusal and grant is recorded -> '||count(*), count(*) = 13 FROM staff_access_sessions;
INSERT INTO t_results(name, ok) SELECT 'refusals recorded with their cause -> '||count(*), count(*) = 5 FROM staff_access_sessions WHERE outcome='denied' AND deny_reason='staff_code_required';
SQL
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || name from t_results order by n"
[ "$($P -At -c "select count(*) from t_results where not ok")" = 0 ] || { echo "FAILED"; exit 1; }
N=$($P -At -c "select count(*) from staff_access_sessions")
$P -c "DROP FUNCTION t_see, t_open; DROP PROCEDURE t;"
$P --single-transaction -f "$HERE/rollback.sql"
[ "$BEFORE" = "$($P -Atc "$FP")" ] && echo "PASS rollback restores the previous rules and access step exactly" || { echo "FAIL rollback differs"; exit 1; }
[ "$N" = "$($P -At -c "select count(*) from staff_access_sessions")" ] && echo "PASS rollback keeps every access record" || { echo "FAIL records changed"; exit 1; }
echo "ALL PASS"
