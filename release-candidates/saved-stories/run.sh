#!/usr/bin/env bash
# Saved Stories rehearsal on a throwaway local Postgres. The shared database is never contacted.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then W=$(mktemp -d); cp "$HERE"/*.sql "$HERE/run.sh" "$W"/; chmod -R a+rX "$W"; exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME=/tmp bash "$W/run.sh"; fi
cd "$HERE"; D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null; pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
P="psql -X -h $D -U postgres -d postgres -v ON_ERROR_STOP=1 -q"
FP="select md5(string_agg(x, '|' order by x)) from (select 'p:' || tablename || policyname || coalesce(qual,'') || coalesce(with_check,'') x from pg_policies union all select 'f:' || p.oid::regprocedure::text || md5(p.prosrc) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname <> 't') q"
$P -f harness.sql
BEFORE=$($P -At -c "$FP")
$P -f schema.sql; $P -f schema.sql
$P -f scenarios.sql >/dev/null
$P -f recovery.sql
AFTER=$($P -At -c "$FP"); KEPT=$($P -At -c "select count(*) from information_schema.columns where table_schema='public' and column_name in ('keep_in_archive','hidden')")
$P -c "insert into t_results(name, ok) values ('switch-off restores the earlier rules and helpers exactly and keeps both new columns -> $KEPT', '$BEFORE' = '$AFTER' and $KEPT = 2)"
$P -f schema.sql
$P -c "insert into t_results(name, ok) values ('applies cleanly again after a switch-off', true)"
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,2) || '  ' || name from t_results order by n"
$P -At -c "select case when count(*) filter (where not ok) = 0 then 'ALL ' || count(*) || ' CHECKS PASSED' else count(*) filter (where not ok) || ' OF ' || count(*) || ' CHECKS FAILED' end from t_results"
