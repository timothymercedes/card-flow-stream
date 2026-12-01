#!/usr/bin/env bash
# Runs the test seller account table against a throwaway local Postgres. Never touches a real database.
# As root, start it with: setpriv --reuid=1000 --regid=1000 --clear-groups env HOME=/tmp bash scripts/connect-test-accounts/run.sh
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL || true
cd "$(dirname "$0")/../.."
SQL="${1:-release-candidates/connect-test-accounts/migration.sql}"
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" start >/dev/null
psql -h "$D" -U postgres -d postgres -v ON_ERROR_STOP=1 -q -f scripts/connect-test-accounts/harness-schema.sql
psql -h "$D" -U postgres -d postgres -v ON_ERROR_STOP=1 -q -f "$SQL"
psql -h "$D" -U postgres -d postgres -v ON_ERROR_STOP=1 -q -f scripts/connect-test-accounts/scenarios.sql 2>&1
