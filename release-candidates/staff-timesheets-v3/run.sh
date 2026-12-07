#!/usr/bin/env bash
# Rehearses step 2 of staff timesheets (on top of step 1 and its scenarios) on a throwaway local Postgres built from the structure-only snapshot of
# the live database (no live rows). The shared
# database is never contacted: all managed connection settings are removed and the server listens on a socket only.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; NAME="$(basename "$HERE")"
if [ "$(id -u)" = "0" ]; then
  W=$(mktemp -d); cp -r "$HERE" "$HERE/../staff-timesheets" "$HERE/../staff-timesheets-v2" "$HERE/../security-order-addresses" "$W"/; chown -R 1000:1000 "$W"; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" bash "$W/$NAME/run.sh"
fi
cd "$HERE"; S=../security-order-addresses
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
P="psql -X -h $D -U postgres -d postgres -q"
M="psql -X -h $D -U authenticator -d postgres -q -v ON_ERROR_STOP=1"
$P -v ON_ERROR_STOP=1 -f $S/harness-pre.sql
gunzip -c $S/snapshot-tables.sql.gz > "$D/tables.sql"; gunzip -c $S/snapshot-functions.sql.gz > "$D/functions.sql"
for pass in 1 2; do
  $P -f "$D/tables.sql" >/dev/null 2>"$D/tables.err" || true
  PGOPTIONS='-c check_function_bodies=off' $P -f "$D/functions.sql" >/dev/null 2>"$D/functions.err" || true
done
$P -v ON_ERROR_STOP=1 -f $S/snapshot-orders-rules.sql
$P -v ON_ERROR_STOP=1 -f $S/harness-post.sql
$P -v ON_ERROR_STOP=1 -c "CREATE TABLE public.t_results(n serial, name text, ok boolean); GRANT ALL ON public.t_results, public.t_results_n_seq TO authenticator, anon, authenticated, service_role;
CREATE FUNCTION public.t(_name text, _role text, _uid text, _sql text, _expect text) RETURNS void LANGUAGE plpgsql AS \$f\$
DECLARE got text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('role', _role, 'sub', coalesce(_uid, ''))::text, true);
  EXECUTE format('SET LOCAL ROLE %I', _role);
  BEGIN EXECUTE _sql INTO got; got := coalesce(got, 'null'); EXCEPTION WHEN OTHERS THEN got := 'ERROR: ' || SQLERRM; END;
  RESET ROLE;
  INSERT INTO public.t_results(name, ok) VALUES (_name || ' -> ' || left(got, 90), got LIKE _expect);
END \$f\$;"
FP="select md5(string_agg(x, '|' order by x)) from (select 'p:' || schemaname || tablename || policyname || coalesce(qual,'') || coalesce(with_check,'') x from pg_policies union all select 'f:' || p.oid::regprocedure::text || md5(p.prosrc) || coalesce(p.proacl::text,'') from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname !~ '^(staff_time_|staff_clock_|staff_break_|staff_activity_ping|owner_time_|t$|tc$|ta$|t_admin$|c$)' union all select 'c:' || table_name || column_name || data_type from information_schema.columns where table_schema = 'public' and table_name !~ '^(staff_time_|staff_shift|t_results)' union all select 'g:' || table_name || grantee || privilege_type from information_schema.table_privileges where table_schema = 'public' and table_name !~ '^(staff_time_|staff_shift|t_results)' union all select 't:' || tgrelid::regclass::text || tgname from pg_trigger where not tgisinternal and tgname !~ '^staff_time_guard') q"
V1=../staff-timesheets; V2=../staff-timesheets-v2
fp() { echo "select md5(string_agg(x, '|' order by x)) from (select 'p:' || schemaname || tablename || policyname || coalesce(qual,'') || coalesce(with_check,'') x from pg_policies union all select 'f:' || p.oid::regprocedure::text || md5(p.prosrc) || coalesce(p.proacl::text,'') from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname !~ '^($1|t|tc|ta|t_admin|c)\$' union all select 'c:' || table_name || column_name || data_type from information_schema.columns where table_schema = 'public' and table_name !~ '^(t_results|t_keep)\$' union all select 'g:' || table_name || grantee || privilege_type from information_schema.table_privileges where table_schema = 'public' and table_name !~ '^(t_results|t_keep)\$' union all select 't:' || tgrelid::regclass::text || tgname from pg_trigger where not tgisinternal) q"; }
$P -v ON_ERROR_STOP=1 -f $V1/setup.sql
$P -v ON_ERROR_STOP=1 -f $V1/schema.sql
$P -v ON_ERROR_STOP=1 -f $V2/schema.sql
# As on the live site: the notifications table refuses unknown types, and the invented accounts accept in-app notices.
$P -v ON_ERROR_STOP=1 -c "DO \$d\$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.notifications'::regclass AND tgfoid = 'public.notifications_validate_insert'::regproc) THEN CREATE TRIGGER trg_notifications_validate BEFORE INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION public.notifications_validate_insert(); END IF; END \$d\$"
FULL_BEFORE=$($P -At -c "$(fp 'none')"); BEFORE=$($P -At -c "$(fp 'staff_time_notify|staff_time_request_correction|staff_time_apply_decision')")
if [ "${WITHOUT_FIX:-}" != "1" ]; then $P -v ON_ERROR_STOP=1 -f schema.sql; fi
AFTER=$($P -At -c "$(fp 'staff_time_notify|staff_time_request_correction|staff_time_apply_decision')")
$P -v ON_ERROR_STOP=1 -f $V1/seed.sql
$P -v ON_ERROR_STOP=1 -c "INSERT INTO auth.users(id, email) VALUES ('00000000-0000-0000-0000-00000000000f', 'f@test.invalid') ON CONFLICT DO NOTHING; INSERT INTO public.notification_preferences(user_id) SELECT id FROM auth.users ON CONFLICT DO NOTHING"
$M -f $V1/scenarios.sql >/dev/null
sed "s/WITH u AS (INSERT INTO auth.users(id, email) VALUES ('00000000-0000-0000-0000-00000000000f', 'f@test.invalid')), r AS/WITH r AS/" $V2/scenarios.sql > "$D/s2.sql"
$M -f "$D/s2.sql" >/dev/null
$M -c "SELECT ta('decisions and Owner requests produced notices of an accepted type', \$\$SELECT (count(*) >= 6)::text || bool_and(type = 'system')::text FROM notifications WHERE link = '/admin/timesheet'\$\$, 'truetrue')" >/dev/null
$M -c "SELECT ta('the reviewer was told about the Owner''s request', \$\$SELECT count(*)::text FROM notifications WHERE body LIKE '%independent review%' AND user_id = '00000000-0000-0000-0000-00000000000b'\$\$, '1')" >/dev/null
$M -c "SELECT ta('(rehearsal: the notifications table starts refusing everything)', \$\$CREATE FUNCTION public.t_refuse() RETURNS trigger LANGUAGE plpgsql AS \$x\$ BEGIN RAISE EXCEPTION 'notifications are down'; END \$x\$; CREATE TRIGGER t_refuse BEFORE INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION public.t_refuse(); SELECT 'ok'\$\$, 'ok')" >/dev/null
$M -c "SELECT tc('(Support acknowledges, clocks in and out)', c('00000000-0000-0000-0000-00000000000d'), \$\$SELECT (staff_clock_out() ? 'id')::text FROM (SELECT staff_time_acknowledge(1)) a, (SELECT staff_clock_in()) b\$\$, 'true')" >/dev/null
$M -c "SELECT tc('(Support asks for a correction)', c('00000000-0000-0000-0000-00000000000d'), \$\$SELECT (staff_time_request_correction((SELECT (j->>'id')::uuid FROM staff_time_my_shifts(now() - interval '1 day', now() + interval '1 day') j), now() - interval '2 hours', now() - interval '1 hour', 'Clocked in an hour late today') IS NOT NULL)::text\$\$, 'true')" >/dev/null
$M -c "SELECT tc('a decision is still recorded when its notice cannot be delivered', c('00000000-0000-0000-0000-00000000000a'), \$\$SELECT owner_time_decide((SELECT (j->>'id')::uuid FROM owner_time_corrections('pending') j), true, NULL)->>'ok'\$\$, 'true')" >/dev/null
$P -c "drop trigger t_refuse on public.notifications; drop function public.t_refuse()"
$P -c "insert into public.t_results(name, ok) values ('apart from the two replaced timesheet functions and the new helper, everything in the database is unchanged -> $BEFORE / $AFTER', '$BEFORE' = '$AFTER' and length('$BEFORE') = 32)"
if [ "${WITHOUT_FIX:-}" != "1" ]; then
$P -v ON_ERROR_STOP=1 -c "drop table if exists public.t_keep" -f rollback.sql
ROLLED=$($P -At -c "$(fp 'none')")
$P -c "insert into public.t_results(name, ok) values ('rollback returns the database exactly to step 2 -> $FULL_BEFORE / $ROLLED', '$FULL_BEFORE' = '$ROLLED')"
$P -v ON_ERROR_STOP=1 -f schema.sql
$P -c "insert into public.t_results(name, ok) values ('the fix applies cleanly again after a rollback', true)"
fi
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,3) || '  ' || name from public.t_results order by n" | grep -v "^PASS" || true
$P -At -c "select case when count(*) filter (where not ok) = 0 then 'ALL ' || count(*) || ' CHECKS PASSED' else count(*) filter (where not ok) || ' OF ' || count(*) || ' CHECKS FAILED' end from public.t_results"
