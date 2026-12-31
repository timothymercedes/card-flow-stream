#!/usr/bin/env bash
# Net-amount step rehearsal on a throwaway local Postgres (fee package installed first). Nothing live is contacted.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL PGSERVICEFILE PGPASSFILE || true
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then W=$(mktemp -d); mkdir -p "$W/withdrawal-fee-reserve/net-amount" "$W/security-order-addresses"; cp "$HERE"/../*.sql "$W/withdrawal-fee-reserve/"; cp "$HERE"/* "$W/withdrawal-fee-reserve/net-amount/"; cp "$HERE"/../../security-order-addresses/* "$W/security-order-addresses/" 2>/dev/null || true; chown -R 1000:1000 "$W"; chmod -R 755 "$W"; exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" bash "$W/withdrawal-fee-reserve/net-amount/run.sh"; fi
export PATH="$(dirname "$(readlink -f "$(command -v initdb)")"):$PATH"
cd "$HERE/.."; D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null; pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
export PGOPTIONS="-c client_min_messages=error"
Q="psql -X -h $D -U postgres -d postgres -q"; P="$Q -v ON_ERROR_STOP=1"; B=../security-order-addresses
$P -f $B/harness-pre.sql
gunzip -c $B/snapshot-tables.sql.gz > "$D/tables.sql"; gunzip -c $B/snapshot-functions.sql.gz > "$D/functions.sql"
for pass in 1 2; do $Q -f "$D/tables.sql" >/dev/null 2>&1 || true; PGOPTIONS='-c check_function_bodies=off' $Q -f "$D/functions.sql" >/dev/null 2>&1 || true; done
$P -f $B/snapshot-orders-rules.sql; $P -f $B/harness-post.sql
$P -f schema.sql; $P -f setup.sql >/dev/null
cd net-amount
$P -f test.sql >/dev/null
$P -f rollback.sql
$P -c "select ck('removal leaves no trace', (select count(*)::text from pg_proc where proname in ('withdrawal_send_amount','withdrawal_apply_provider_state_net')), '0')" >/dev/null
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,3) || '  ' || name || case when ok then '' else '   [got ' || coalesce(got,'null') || ']' end from t_results order by n"
$P -At -c "select case when count(*) filter (where not ok) = 0 then 'ALL ' || count(*) || ' CHECKS PASSED' else count(*) filter (where not ok) || ' OF ' || count(*) || ' CHECKS FAILED' end from t_results"
