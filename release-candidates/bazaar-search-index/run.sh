#!/usr/bin/env bash
# PB Bazaar search lookups: rehearsal on a throwaway local Postgres built from the structure-only copy of the
# live database. The shared database and its files are never contacted.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; NAME="$(basename "$HERE")"
if [ "$(id -u)" = 0 ]; then
  W=$(mktemp -d); for d in "$NAME" security-order-addresses; do cp -r "$HERE/../$d" "$W/"; done
  chown -R 1000:1000 "$W"; chmod 755 "$W"; exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" bash "$W/$NAME/run.sh"
fi
export PATH="$(dirname "$(readlink -f "$(command -v initdb)")"):$PATH"
cd "$HERE"; D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null; pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
export PGOPTIONS="-c client_min_messages=warning"
Q="psql -X -h $D -U postgres -d postgres -q"; P="$Q -v ON_ERROR_STOP=1"; B=../security-order-addresses
$P -f $B/harness-pre.sql
gunzip -c $B/snapshot-tables.sql.gz > "$D/tables.sql"; gunzip -c $B/snapshot-functions.sql.gz > "$D/functions.sql"
for pass in 1 2; do $Q -f "$D/tables.sql" >/dev/null 2>&1 || true; PGOPTIONS='-c check_function_bodies=off' $Q -f "$D/functions.sql" >/dev/null 2>&1 || true; done
$P -f $B/snapshot-orders-rules.sql; $P -f $B/harness-post.sql
$P -f setup.sql >/dev/null
HASHES="select string_agg(proname || ':' || md5(prosrc), ',' order by proname) from pg_proc where pronamespace='public'::regnamespace and proname in ('security_catalog_visible','bazaar_store_is_active','bazaar_store_role_in','is_bazaar_admin')"
$P -c "select chk('the four steps that decide who sees a product match the live database', \$\$$HASHES\$\$, '$(cat live-hashes.txt)')" >/dev/null
$P -f scenarios-before.sql >/dev/null
$P --single-transaction -f schema.sql; $P --single-transaction -f schema.sql
$P -f scenarios.sql >/dev/null
$P -f rollback.sql; $P -f rollback.sql
$P -f scenarios-rollback.sql >/dev/null
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,3) || '  ' || name || case when ok then '' else '   [got ' || coalesce(got,'null') || ']' end from t_results order by n"
echo "Search time as a visitor on 12,003 products (median of 5, milliseconds):"
$P -At -F ' ' -c "select rpad(term, 14), 'before ' || (percentile_cont(0.5) within group (order by ms) filter (where stage='before'))::numeric(10,2), 'after ' || (percentile_cont(0.5) within group (order by ms) filter (where stage='after'))::numeric(10,2) from t_times group by term order by term"
$P -At -c "select case when count(*) filter (where not ok) = 0 then 'ALL ' || count(*) || ' CHECKS PASSED' else count(*) filter (where not ok) || ' OF ' || count(*) || ' CHECKS FAILED' end from t_results"
[ "$($P -At -c 'select count(*) from t_results where not ok')" = 0 ]
