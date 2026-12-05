#!/usr/bin/env bash
# Tests the seller order/listing guard candidate on a throwaway local Postgres; never touches the shared database.
# As root: setpriv --reuid=1000 --regid=1000 --clear-groups env HOME=/tmp bash scripts/security/seller-outcome-guards/run.sh
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL || true
cd "$(dirname "$0")"
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" start >/dev/null
P=(psql -h "$D" -U postgres -d postgres -v ON_ERROR_STOP=1 -q)
"${P[@]}" -f harness-schema.sql
"${P[@]}" -f candidate.sql
"${P[@]}" -f candidate.sql   # re-runnable
"${P[@]}" -f scenarios.sql 2>&1 | tee "$D/out"
echo "passed: $(grep -c 'PASS' "$D/out")  failed: $(grep -c 'FAIL' "$D/out" || true)"
"${P[@]}" -f rollback.sql
"${P[@]}" -c "SET ROLE authenticated; SELECT set_config('test.uid','11111111-1111-1111-1111-111111111111',false); UPDATE public.listings SET sold_count=2 WHERE id='00000000-0000-0000-0000-0000000000b1';" && echo "rollback restores previous behaviour"
