#!/usr/bin/env bash
# Seller payout protection on a throwaway local Postgres; never touches the shared database.
set -euo pipefail
cd "$(dirname "$0")"
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE
D=$(mktemp -d); export PGHOST=$D PGPORT=55433 PGUSER=postgres PGDATABASE=postgres
initdb -D $D/data -U postgres -A trust >/dev/null
pg_ctl -D $D/data -o "-k $D -p 55433 -c listen_addresses=''" -l $D/log start -w >/dev/null
trap 'pg_ctl -D $D/data stop -m fast >/dev/null' EXIT
q(){ psql -X -q -v ON_ERROR_STOP=1 "$@"; }
q -f harness.sql; q -f migration.sql >/dev/null; q -f scenarios.sql
