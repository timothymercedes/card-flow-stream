#!/usr/bin/env bash
# Rehearses step 2 of staff timesheets (on top of step 1 and its scenarios) on a throwaway local Postgres built from the structure-only snapshot of
# the live database (no live rows). The shared
# database is never contacted: all managed connection settings are removed and the server listens on a socket only.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; NAME="$(basename "$HERE")"
if [ "$(id -u)" = "0" ]; then
  W=$(mktemp -d); cp -r "$HERE" "$HERE/../staff-timesheets" "$HERE/../security-order-addresses" "$W"/; chown -R 1000:1000 "$W"; chmod 755 "$W"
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
V1=../staff-timesheets
NEW="staff_time_reviewer_guard|staff_time_is_reviewer|staff_time_apply_decision|staff_time_review_queue|staff_time_review_decide|owner_time_reviewers|owner_time_set_reviewer"
REPL="staff_time_shift_json|staff_time_status|staff_time_request_correction|owner_time_decide"
fp() { echo "select md5(string_agg(x, '|' order by x)) from (select 'p:' || schemaname || tablename || policyname || coalesce(qual,'') || coalesce(with_check,'') x from pg_policies union all select 'f:' || p.oid::regprocedure::text || md5(p.prosrc) || coalesce(p.proacl::text,'') from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname !~ '^($1|t|tc|ta|t_admin|c)\$' union all select 'c:' || table_name || column_name || data_type from information_schema.columns where table_schema = 'public' and table_name !~ '^(staff_time_reviewers|t_results|t_keep)\$' union all select 'g:' || table_name || grantee || privilege_type from information_schema.table_privileges where table_schema = 'public' and table_name !~ '^(staff_time_reviewers|t_results|t_keep)\$' union all select 't:' || tgrelid::regclass::text || tgname from pg_trigger where not tgisinternal and tgrelid::regclass::text !~ 'staff_time_reviewers') q"; }
$P -v ON_ERROR_STOP=1 -f $V1/setup.sql
$P -v ON_ERROR_STOP=1 -f $V1/schema.sql
$P -v ON_ERROR_STOP=1 -f $V1/seed.sql
$M -f $V1/scenarios.sql >/dev/null
STEP1=$($P -At -c "select count(*) filter (where not ok) || ' failed of ' || count(*) from public.t_results")
$P -c "truncate public.t_results restart identity"
$P -c "insert into public.t_results(name, ok) values ('step 1 as it is on the live database still passes its own checks first -> $STEP1', '$STEP1' like '0 failed%')"
FULL_BEFORE=$($P -At -c "$(fp 'none')"); BEFORE=$($P -At -c "$(fp "$NEW|$REPL")")
$P -v ON_ERROR_STOP=1 -f schema.sql
AFTER=$($P -At -c "$(fp "$NEW|$REPL")")
$M -f scenarios.sql >/dev/null
$P -c "insert into public.t_results(name, ok) values ('apart from the four replaced timesheet functions, every existing table, column, policy, function, grant and trigger is unchanged -> $BEFORE / $AFTER', '$BEFORE' = '$AFTER' and length('$BEFORE') = 32)"
$P -v ON_ERROR_STOP=1 -c "drop table if exists public.t_keep" -f rollback.sql
ROLLED=$($P -At -c "$(fp 'none')")
$P -c "insert into public.t_results(name, ok) values ('rollback returns the database exactly to step 1, replaced functions included -> $FULL_BEFORE / $ROLLED', '$FULL_BEFORE' = '$ROLLED')"
$P -v ON_ERROR_STOP=1 -f schema.sql
$P -c "insert into public.t_results(name, ok) values ('step 2 applies cleanly again after a rollback', true)"
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,2) || '  ' || name from public.t_results order by n"
$P -At -c "select case when count(*) filter (where not ok) = 0 then 'ALL ' || count(*) || ' CHECKS PASSED' else count(*) filter (where not ok) || ' OF ' || count(*) || ' CHECKS FAILED' end from public.t_results"
