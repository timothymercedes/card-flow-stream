#!/usr/bin/env bash
# Private-show chat candidate on a throwaway local Postgres: shows the gap, applies the fix twice, checks who can and cannot
# use chat, rolls back (gap returns), applies again. Never touches the shared database.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then W=$(mktemp -d); mkdir "$W/c"; cp "$HERE"/*.sql "$HERE/run.sh" "$W"/; cp "$HERE"/../communications/{harness,apply}.sql "$W/c/"; chmod -R a+rX "$W"; exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME=/tmp COMM="$W/c" bash "$W/run.sh"; fi
COMM="${COMM:-$HERE/../communications}"; cd "$HERE"
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" start >/dev/null
P="psql -h $D -U postgres -d postgres -v ON_ERROR_STOP=1 -q"
F='s/^psql:[^ ]* NOTICE:  //'
$P -f "$COMM/harness.sql"; $P -f "$COMM/apply.sql"; $P -f stubs.sql
echo "### BEFORE THE FIX"; $P -v RUN=0 -f scenarios.sql 2>&1 | sed "$F"; $P -f gap.sql 2>&1 | sed "$F"
echo "### FIX APPLIED (twice, to prove it is repeatable)"; $P -f apply.sql; $P -f apply.sql
$P -v RUN=1 -f scenarios.sql 2>&1 | sed "$F"; $P -f outsiders.sql 2>&1 | sed "$F"
echo "### ROLLBACK"; $P -f rollback.sql; $P -f gap.sql 2>&1 | sed "$F"
$P -Atc "select 'ROLLBACK CHECK: candidate rules left = ' || count(*) from pg_policies where policyname in ('Chat reads follow the show audience','Chat writes follow the show audience','Live reactions follow the show audience','Chat actions follow the show audience','Live reactions are added inside the show audience')"
echo "### RE-APPLY"; $P -f apply.sql; $P -v RUN=2 -f scenarios.sql 2>&1 | sed "$F" | grep -c '^PASS' | sed 's/^/scenarios passing after re-apply: /'; $P -f outsiders.sql 2>&1 | sed "$F" | grep -c '^PASS' | sed 's/^/outsider checks passing after re-apply: /'
