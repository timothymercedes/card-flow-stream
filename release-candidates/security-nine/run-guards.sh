#!/usr/bin/env bash
set -euo pipefail
if [ "$(id -u)" = 0 ]; then
  exec setpriv --reuid=1000 --regid=1000 --clear-groups bash "$0" "$@"
fi
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL || true
ROOT=$(realpath "$(dirname "$0")")
D=$(mktemp -d)
trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" start >/dev/null
q() { psql -X -h "$D" -U postgres -d postgres -v ON_ERROR_STOP=1 -q "$@"; }
q -f "$ROOT/guards-harness.sql"
q -f "$ROOT/withdrawal-and-sale-guards.sql"
q -f "$ROOT/arena-log-read-guard.sql"
q -f "$ROOT/guards-scenarios.sql"
q -f "$ROOT/payment-atomic-fixture.sql"
q -f "$ROOT/payment-scenarios.sql"
q -f "$ROOT/arena-log-scenarios.sql"