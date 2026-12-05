#!/usr/bin/env bash
# Story Highlights recursion fix on a throwaway local Postgres: shows today's error, applies twice, runs checks,
# rolls back (error returns), re-applies. Never touches the shared database.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then W=$(mktemp -d); cp "$HERE"/*.sql "$HERE/run.sh" "$W"/; chmod -R a+rX "$W"; exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME=/tmp bash "$W/run.sh"; fi
cd "$HERE"; D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres >/dev/null; pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" start >/dev/null
P="psql -h $D -U postgres -d postgres -v ON_ERROR_STOP=1 -q"; F='s/^psql:[^ ]* NOTICE:  //'
gap(){ if $P -c "select as_user('00000000-0000-0000-0000-0000000000b1'); select count(*) from story_highlights;" >/dev/null 2>"$D/err"; then echo "GAP CHECK ($1): highlight read works"; else echo "GAP CHECK ($1): $(grep -o 'infinite recursion[^"]*' "$D/err" | head -1)"; fi; }
$P -f harness.sql
$P -f rollback.sql
gap "live rule today"
$P -f apply.sql; $P -f apply.sql
gap "after fix"
$P -f scenarios.sql 2>&1 | sed "$F"
$P -f rollback.sql; gap "after rollback"
$P -f apply.sql; gap "after re-apply"
$P -f scenarios.sql 2>&1 | sed "$F" | grep -c PASS | sed 's/^/PASS count after re-apply: /'
