#!/usr/bin/env bash
# CJ lookup limit: rehearsal on a throwaway local Postgres built from the structure-only copy of the live
# database. The shared database is never contacted.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then W=$(mktemp -d); mkdir -p "$W/cj-lookup-limit" "$W/security-order-addresses"; cp "$HERE"/*.sql "$HERE/run.sh" "$W/cj-lookup-limit/"; cp "$HERE"/../security-order-addresses/{harness-pre.sql,harness-post.sql,snapshot-orders-rules.sql,snapshot-tables.sql.gz,snapshot-functions.sql.gz} "$W/security-order-addresses/"; chmod -R a+rX "$W"; exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME=/tmp bash "$W/cj-lookup-limit/run.sh"; fi
export PATH="$(dirname "$(readlink -f "$(command -v initdb)")"):$PATH"
cd "$HERE"; D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null; pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
export PGOPTIONS="-c client_min_messages=warning"
Q="psql -X -h $D -U postgres -d postgres -q"; P="$Q -v ON_ERROR_STOP=1"; B=../security-order-addresses
$P -f $B/harness-pre.sql
gunzip -c $B/snapshot-tables.sql.gz > "$D/tables.sql"; gunzip -c $B/snapshot-functions.sql.gz > "$D/functions.sql"
for pass in 1 2; do $Q -f "$D/tables.sql" >/dev/null 2>&1 || true; PGOPTIONS='-c check_function_bodies=off' $Q -f "$D/functions.sql" >/dev/null 2>&1 || true; done
$P -f $B/snapshot-orders-rules.sql; $P -f $B/harness-post.sql
$P -f helpers.sql
FP="select md5(string_agg(p.proname || md5(p.prosrc), ',' order by p.proname, p.oid)) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname !~ '^(cj_lookup_|t\$)'"
BEFORE=$($P -At -c "$FP")
$P -f schema.sql; $P -f schema.sql
$P -c "insert into t_results(name, ok) values ('the package applies twice without error', true)"
AFTER=$($P -At -c "$FP")
$P -c "insert into t_results(name, ok, got) values ('no existing function was changed by the package', '$BEFORE' = '$AFTER', '$AFTER')"
$P -f scenarios.sql >/dev/null
# Simultaneous requests: four sessions of 60 lookups each for one staff member must stop at exactly 120.
C=00000000-0000-0000-0000-0000000000a4
$P -c "insert into auth.users (id) values ('$C') on conflict do nothing; insert into public.user_roles (user_id, role) values ('$C', 'admin') on conflict do nothing;"
for i in 1 2 3 4; do ( for j in $(seq 1 60); do echo "begin; select set_config('request.jwt.claims', '{\"sub\":\"$C\",\"role\":\"authenticated\"}', true); set local role authenticated; select public.cj_lookup_take(); commit;"; done | $Q >/dev/null 2>&1 ) & done; wait
$P -c "insert into t_results(name, ok, got) select '240 simultaneous lookups stop at exactly 120', used = 120, used::text from public.cj_lookup_usage where user_id = '$C'"
$P -f recovery.sql
$P -c "select t('switched off: the counting step is gone and counters are kept', null, \$\$select (select count(*) from pg_proc where proname = 'cj_lookup_take')::text || ':' || (select (count(*) > 0)::text from public.cj_lookup_usage)\$\$, '0:true')" >/dev/null
$P -f schema.sql
$P -c "select t('switched back on: counting resumes from the kept counters', '00000000-0000-0000-0000-0000000000a1', \$\$select (public.cj_lookup_take()->>'remaining')\$\$, '118')" >/dev/null
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,3) || '  ' || name || case when ok then '' else '   [got ' || coalesce(got,'null') || ']' end from t_results order by n"
$P -At -c "select case when count(*) filter (where not ok) = 0 then 'ALL ' || count(*) || ' CHECKS PASSED' else count(*) filter (where not ok) || ' OF ' || count(*) || ' CHECKS FAILED' end from t_results"
