#!/usr/bin/env bash
# Rehearses apply.sql (twice), the scenarios, then rollback.sql on a throwaway local Postgres.
# Postgres refuses to start as root: run as an unprivileged user from a copy that user can read.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL || true
cd "$(dirname "$0")"
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" start >/dev/null
P="psql -h $D -U postgres -d postgres -v ON_ERROR_STOP=1 -q"
$P -f harness-schema.sql
$P -f apply.sql
$P -f apply.sql
$P -f scenarios.sql >/dev/null
$P -f rollback.sql
psql -h "$D" -U postgres -d postgres -q -f scenarios-rollback.sql 2>&1
