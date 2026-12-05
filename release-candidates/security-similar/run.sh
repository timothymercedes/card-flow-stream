#!/usr/bin/env bash
# Rehearses the candidate on a throwaway local Postgres: shows today's gaps, applies twice, runs the checks,
# rolls back (gaps return), applies again. Never touches the shared database.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then W=$(mktemp -d); cp "$HERE"/*.sql "$HERE/run.sh" "$W"/; chmod -R a+rX "$W"; exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME=/tmp bash "$W/run.sh"; fi
cd "$HERE"; D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres >/dev/null; pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" start >/dev/null
P="psql -h $D -U postgres -d postgres -v ON_ERROR_STOP=1 -q"; F='s/^psql:[^ ]* NOTICE:  //'
gap(){ echo "--- $1"; $P -At -f gap.sql | grep GAP; }
$P -f harness.sql
gap "before the fix"
$P -f apply.sql; $P -f apply.sql 2>&1 | grep -v "does not exist, skipping" || true
$P -f scenarios.sql 2>&1 | sed "$F" | grep -E "PASS|FAIL|ERROR"
$P -f rollback.sql; gap "after rollback"
$P -f apply.sql; gap "after re-apply"
