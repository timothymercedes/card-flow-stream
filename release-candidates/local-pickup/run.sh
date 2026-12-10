#!/usr/bin/env bash
# Local pickup codes on a throwaway local Postgres; never touches the shared database.
# Base = the payout protection and envelope release already live (scripts/payout-isolated, scripts/envelope-release).
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"
if [ "$(id -u)" = "0" ]; then
  W=$(mktemp -d); mkdir -p "$W/release-candidates" "$W/scripts"
  cp -r "$HERE" "$W/release-candidates/"; cp -r "$ROOT/scripts/payout-isolated" "$ROOT/scripts/envelope-release" "$W/scripts/"
  chown -R 1000:1000 "$W"; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" bash "$W/release-candidates/local-pickup/run.sh"
fi
# /usr/bin/initdb is a link; use the real folder so Postgres finds its own files.
export PATH="$(dirname "$(readlink -f "$(command -v initdb)")"):$PATH"
cd "$HERE"; S=../../scripts
D=$(mktemp -d); export PGHOST=$D PGPORT=55461 PGUSER=postgres PGDATABASE=postgres
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -p 55461 -c listen_addresses=''" -l "$D/log" start -w >/dev/null
trap 'pg_ctl -D "$D/data" stop -m fast >/dev/null; rm -rf "$D"' EXIT
q(){ psql -X -q -v ON_ERROR_STOP=1 "$@"; }
q -f $S/payout-isolated/harness.sql
q -c "ALTER TABLE orders ADD COLUMN carrier text, ADD COLUMN shipping_amount numeric DEFAULT 0, ADD COLUMN label_transaction_id text, ADD COLUMN carrier_delivered_at timestamptz, ADD COLUMN payout_hold_reason text" 2>/dev/null || true
q -f $S/payout-isolated/migration.sql >/dev/null
q -f $S/envelope-release/migration.sql >/dev/null
q -f schema.sql >/dev/null
q -f schema.sql >/dev/null   # repeatable
q -f scenarios.sql 2>&1 | grep -E "PASS|FAIL|ERROR" | sed -E "s/^.*NOTICE:  //" | tee "$D/out"
! grep -qE "FAIL|ERROR" "$D/out"; echo "$(grep -c PASS "$D/out") CHECKS PASSED"
