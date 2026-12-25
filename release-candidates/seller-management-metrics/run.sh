#!/usr/bin/env bash
# Unpaid live win recovery: rehearsal on a throwaway local Postgres built from the
# structure-only copy of the live database. The shared database is never contacted.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then W=$(mktemp -d); cp -r "$HERE" "$W/seller-management-metrics"; cp -r "$HERE/../unpaid-win-recovery" "$W/"; cp -r "$HERE/../security-order-addresses" "$W/"; chown -R nobody "$W"; exec setpriv --reuid=nobody --regid=nogroup --clear-groups env HOME="$W" bash "$W/seller-management-metrics/run.sh"; fi
export PATH="$(dirname "$(readlink -f "$(command -v initdb)")"):$PATH"
cd "$HERE"; D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null; pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
export PGOPTIONS="-c client_min_messages=warning"
Q="psql -X -h $D -U postgres -d postgres -q"; P="$Q -v ON_ERROR_STOP=1"; B=../security-order-addresses
$P -f $B/harness-pre.sql
gunzip -c $B/snapshot-tables.sql.gz > "$D/tables.sql"; gunzip -c $B/snapshot-functions.sql.gz > "$D/functions.sql"
for pass in 1 2; do $Q -f "$D/tables.sql" >/dev/null 2>&1 || true; PGOPTIONS='-c check_function_bodies=off' $Q -f "$D/functions.sql" >/dev/null 2>&1 || true; done
$P -f $B/snapshot-orders-rules.sql; $P -f $B/harness-post.sql
$P -f ../unpaid-win-recovery/setup.sql
$P -f schema.sql; $P -f schema.sql
$P -c "select t('guest cannot read performance', 'anon', \$\$select seller_management_metrics()::text\$\$, 'ERROR: permission denied%')" >/dev/null
$P -c "select t('seller sees null instead of invented completion', '00000000-0000-0000-0000-0000000000a1', \$\$select (seller_management_metrics()->'completion')::text\$\$, 'null')" >/dev/null
$P -c "select t('buyer cannot see seller performance', '00000000-0000-0000-0000-0000000000b1', \$\$select (seller_management_metrics()->'rating')::text\$\$, 'null')" >/dev/null
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,3) || ' ' || name || ' [' || coalesce(got,'') || ']' from t_results order by n"
$P -At -c "select case when count(*) filter(where not ok)=0 then 'ALL ' || count(*) || ' CHECKS PASSED' else 'FAILED' end from t_results"
$P -At -c "select count(*) filter(where not ok)=0 from t_results" | grep -qx t
