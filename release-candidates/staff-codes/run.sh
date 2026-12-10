#!/usr/bin/env bash
# Rehearses the staff-codes candidate on a throwaway local Postgres built from the structure-only snapshot of
# the live database (no live rows). The shared
# database is never contacted: all managed connection settings are removed and the server listens on a socket only.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; NAME="$(basename "$HERE")"
if [ "$(id -u)" = "0" ]; then
  W=$(mktemp -d); cp -r "$HERE" "$HERE/../security-order-addresses" "$W"/; chown -R 1000:1000 "$W"; chmod 755 "$W"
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
# As on the live site: the notifications table refuses unknown kinds of notice.
$P -v ON_ERROR_STOP=1 -c "DO \$d\$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.notifications'::regclass AND tgfoid = 'public.notifications_validate_insert'::regproc) THEN CREATE TRIGGER trg_notifications_validate BEFORE INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION public.notifications_validate_insert(); END IF; END \$d\$"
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
FP="select md5(string_agg(x, '|' order by x)) from (select 'p:' || schemaname || tablename || policyname || coalesce(qual,'') || coalesce(with_check,'') x from pg_policies union all select 'f:' || p.oid::regprocedure::text || md5(p.prosrc) || coalesce(p.proacl::text,'') from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname !~ '^(staff_auth_|staff_code_|t$|tc$|ta$|t_admin$|c$)' union all select 'c:' || table_name || column_name || data_type from information_schema.columns where table_schema = 'public' and table_name !~ '^(staff_auth_|t_results)' union all select 'g:' || table_name || grantee || privilege_type from information_schema.table_privileges where table_schema = 'public' and table_name !~ '^(staff_auth_|t_results)' union all select 't:' || tgrelid::regclass::text || tgname from pg_trigger where not tgisinternal and tgname !~ '^staff_auth_') q"
$P -v ON_ERROR_STOP=1 -f setup.sql
BEFORE=$($P -At -c "$FP")
$P -v ON_ERROR_STOP=1 -f schema.sql
AFTER=$($P -At -c "$FP")
$P -v ON_ERROR_STOP=1 -f seed.sql
# The invented accounts accept in-app notices, so every notice is really attempted.
$P -c "INSERT INTO public.notification_preferences(user_id) SELECT id FROM auth.users ON CONFLICT DO NOTHING" >/dev/null 2>&1 || true
$P -c "INSERT INTO public.notification_preferences(user_id) SELECT DISTINCT user_id FROM public.user_roles ON CONFLICT DO NOTHING" >/dev/null 2>&1 || true
$M -f scenarios.sql >/dev/null
$M -f notices.sql >/dev/null
$P -c "insert into public.t_results(name, ok) values ('existing tables, columns, policies, functions, grants and triggers are unchanged by the candidate -> ' || '$BEFORE' || ' / ' || '$AFTER', '$BEFORE' = '$AFTER' and length('$BEFORE') = 32)"
$P -v ON_ERROR_STOP=1 -f rollback.sql
GONE=$($P -At -c "select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname like 'staff_auth_%'")
GONEF=$($P -At -c "select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and (p.proname like 'staff_auth_%' or p.proname like 'staff_code_%')")
ROLLED=$($P -At -c "$FP")
$P -c "insert into public.t_results(name, ok) values ('rollback removes every table and function it added (left: $GONE tables, $GONEF functions) and leaves the rest as it was', $GONE = 0 and $GONEF = 0 and '$ROLLED' = '$BEFORE')"
$P -v ON_ERROR_STOP=1 -f schema.sql
$P -c "insert into public.t_results(name, ok) values ('the candidate applies cleanly again after a rollback', true)"
# Production switch-off: records stay, entry points go.
$P -v ON_ERROR_STOP=1 -c "insert into public.staff_auth_code_events(user_id, actor_id, event) values ('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000a','code_set')"
$P -v ON_ERROR_STOP=1 -f recovery.sql
KEPT=$($P -At -c "select (select count(*) from pg_tables where schemaname='public' and tablename like 'staff_auth_%') || '/' || (select count(*) from public.staff_auth_code_events) || '/' || (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like 'staff_code_%') || '/' || (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname = 'staff_auth_events_immutable')")
$P -c "insert into public.t_results(name, ok) values ('the production switch-off keeps all four record sets, their rows and the history guard, and removes every entry point -> $KEPT', '$KEPT' = '4/1/0/1')"
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,2) || '  ' || name from public.t_results order by n"
$P -At -c "select case when count(*) filter (where not ok) = 0 then 'ALL ' || count(*) || ' CHECKS PASSED' else count(*) filter (where not ok) || ' OF ' || count(*) || ' CHECKS FAILED' end from public.t_results"
