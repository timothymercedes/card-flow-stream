#!/usr/bin/env bash
# Runs migration 0078 against a throwaway local Postgres with production-shaped stubs.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL || true
cd "$(dirname "$0")/../../.."
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" start >/dev/null
psql -h "$D" -U postgres -d postgres -v ON_ERROR_STOP=1 -q -f scripts/security/0078/harness-schema.sql
psql -h "$D" -U postgres -d postgres -v ON_ERROR_STOP=1 -q -f scripts/security/0078/0078_reward_trust.sql
psql -h "$D" -U postgres -d postgres -v ON_ERROR_STOP=1 -q -f scripts/security/0078/0078_reward_trust.sql
psql -h "$D" -U postgres -d postgres -v ON_ERROR_STOP=1 -q -f scripts/security/0078/scenarios.sql 2>&1
