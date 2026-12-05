#!/usr/bin/env bash
# Runs the grant candidate, its rollback and the candidate again on a throwaway local Postgres. Never touches the shared database.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL || true
if [ "$(id -u)" = 0 ]; then W=$(mktemp -d); cp "$(dirname "$0")"/*.sql "$0" "$W"/; chmod -R a+rX "$W"; exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME=/tmp bash "$W/run.sh"; fi
cd "$(dirname "$0")"
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" start >/dev/null
P="psql -h $D -U postgres -d postgres -v ON_ERROR_STOP=1 -q"
$P -f harness.sql
$P -f apply.sql; $P -f apply.sql
$P -f scenarios.sql 2>&1
$P -f rollback.sql
$P -Atc "select 'ROLLBACK CHECK: anon can execute release_order_funds again = ' || has_function_privilege('anon','public.release_order_funds(uuid,text)','EXECUTE')"
$P -f apply.sql
$P -Atc "select 'RE-APPLY CHECK: anon can execute release_order_funds = ' || has_function_privilege('anon','public.release_order_funds(uuid,text)','EXECUTE')"
