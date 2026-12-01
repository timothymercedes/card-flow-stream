#!/usr/bin/env bash
# Shipping-scan hardening on a throwaway local Postgres; never touches the shared database. Run as a non-root user.
set -euo pipefail
cd "$(dirname "$0")"
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL
D=$(mktemp -d); export PGHOST=$D PGPORT=55448 PGUSER=postgres PGDATABASE=postgres
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -p 55448 -c listen_addresses=''" -l "$D/log" start -w >/dev/null
trap 'pg_ctl -D "$D/data" stop -m fast >/dev/null; rm -rf "$D"' EXIT
q(){ psql -X -q -v ON_ERROR_STOP=1 "$@"; }
q -f harness.sql
q -f ../../release-candidates/security-shipping-scans/migration.sql
q -f ../../release-candidates/security-shipping-scans/migration.sql   # repeatable
q -f scenarios.sql
