#!/usr/bin/env bash
set -euo pipefail
if [ "$(id -u)" = 0 ]; then exec setpriv --reuid=1000 --regid=1000 --clear-groups bash "$0"; fi
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL || true
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" start >/dev/null
for f in harness.sql setup.sql scenarios.sql; do psql -h "$D" -U postgres -d postgres -v ON_ERROR_STOP=1 -q -f "scripts/social-interactions/$f"; done
