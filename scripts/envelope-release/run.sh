#!/usr/bin/env bash
# Untracked-envelope payout release on a throwaway local Postgres; never touches the shared database.
# Run as a non-root user. Base = the payout protection already live (scripts/payout-isolated).
set -euo pipefail
cd "$(dirname "$0")"
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL
D=$(mktemp -d); export PGHOST=$D PGPORT=55447 PGUSER=postgres PGDATABASE=postgres
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -p 55447 -c listen_addresses=''" -l "$D/log" start -w >/dev/null
trap 'pg_ctl -D "$D/data" stop -m fast >/dev/null; rm -rf "$D"' EXIT
q(){ psql -X -q -v ON_ERROR_STOP=1 "$@"; }
q -f ../payout-isolated/harness.sql
q -c "ALTER TABLE orders ADD COLUMN carrier text, ADD COLUMN shipping_amount numeric DEFAULT 0, ADD COLUMN label_transaction_id text, ADD COLUMN carrier_delivered_at timestamptz, ADD COLUMN payout_hold_reason text" 2>/dev/null || true
q -f ../payout-isolated/migration.sql >/dev/null
q -f base-check.sql
q -f migration.sql >/dev/null
q -f migration.sql >/dev/null   # repeatable
q -f scenarios.sql
