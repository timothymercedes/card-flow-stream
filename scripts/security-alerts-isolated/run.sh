#!/usr/bin/env bash
# End-to-end check of Security alert reading and review on a throwaway local database and data API.
# Usage: scripts/security-alerts-isolated/run.sh   (needs initdb/psql and `nix shell nixpkgs#postgrest`)
set -euo pipefail
PG_BIN="$(dirname "$(readlink -f "$(command -v initdb)")")"; export PATH="$PG_BIN:$PATH"
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL SUPABASE_URL SUPABASE_SERVICE_ROLE_KEY || true
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"
if [ "$(id -u)" = 0 ]; then
  D=$(mktemp -d); chown 1000:1000 "$D"; chmod 755 "$D"
  RUNPG=(setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$D")
else D=$(mktemp -d); RUNPG=(env); fi
trap '[ -n "${REST_PID:-}" ] && kill "$REST_PID" 2>/dev/null || true; "${RUNPG[@]}" pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
"${RUNPG[@]}" initdb -D "$D/data" -U postgres -A trust >/dev/null
PORT=$((20000 + RANDOM % 20000)); API_PORT=$((PORT + 1))
"${RUNPG[@]}" pg_ctl -D "$D/data" -o "-k $D -p $PORT -c listen_addresses=127.0.0.1" -l "$D/log" -w start >/dev/null
psql -X -h 127.0.0.1 -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1 -d postgres -f "$HERE/setup.sql" >/dev/null
SECRET="isolated-test-secret-isolated-test-secret-0123456789"
PGRST_DB_URI="postgres://authenticator@127.0.0.1:$PORT/postgres" PGRST_DB_SCHEMAS=public PGRST_DB_ANON_ROLE=anon PGRST_JWT_SECRET="$SECRET" PGRST_SERVER_PORT="$API_PORT" PGRST_DB_MAX_ROWS=1000 \
  nix shell nixpkgs#postgrest -c postgrest > "$D/rest.log" 2>&1 & REST_PID=$!
for _ in $(seq 1 60); do curl -fsS "http://127.0.0.1:$API_PORT/profiles?limit=1" >/dev/null 2>&1 && break; sleep 0.5; done
cd "$ROOT" && E2E_API="http://127.0.0.1:$API_PORT" E2E_JWT_SECRET="$SECRET" bun "$HERE/e2e.ts" || { tail -20 "$D/rest.log"; exit 1; }
