#!/usr/bin/env bash
# Rehearsal on a throwaway local Postgres. Touches no shared database.
set -euo pipefail
export PATH=/nix/store/3480mhyhc4fzfja456k38yj2z9hg42ix-postgresql-18.7/bin:$PATH
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then
 W=$(mktemp -d); cp "$HERE"/*.sql "$HERE/run.sh" "$W/"; chown -R 1000:1000 "$W"; chmod 755 "$W"
 exec setpriv --reuid=1000 --regid=1000 --clear-groups bash "$W/run.sh"
fi
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
P="psql -X -h $D -U postgres -d postgres -q -v ON_ERROR_STOP=1"
$P -f "$HERE/setup.sql"
$P -f "$HERE/apply.sql"
(cd "$HERE" && $P -f scenarios.sql -f pause-scenarios.sql) 2>&1 | sed -n -e 's/.*NOTICE:  //p' -e '/ERROR/,+3p'
echo "ALL PASS: $($P -Atc "SELECT count(*) FROM t.passed") checks"
