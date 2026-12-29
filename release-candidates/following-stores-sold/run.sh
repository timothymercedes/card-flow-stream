#!/usr/bin/env bash
set -euo pipefail
PG_BIN="$(dirname "$(readlink -f "$(command -v initdb 2>/dev/null || find /nix/store /usr/lib/postgresql -maxdepth 4 -name initdb 2>/dev/null | head -n1)")")"
export PATH="$PG_BIN:$PATH"
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL
DIR="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then
  W=$(mktemp -d); cp -R "$DIR"/. "$W"/; chown -R 1000:1000 "$W"; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" PATH="$PATH" bash "$W/run.sh"
fi
TMP="$(mktemp -d /tmp/pg-following-sold-XXXXXX)"
trap 'pg_ctl -D "$TMP/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$TMP"' EXIT
initdb -D "$TMP/data" --auth=trust -U postgres >/dev/null
pg_ctl -D "$TMP/data" -o "-k $TMP -h ''" -l "$TMP/pg.log" start >/dev/null
PSQL="psql -h $TMP -U postgres -d postgres -v ON_ERROR_STOP=1 -At"

$PSQL -f "$DIR/setup.sql" >/dev/null
$PSQL -f "$DIR/rollback.sql" >/dev/null

# 1. Confirm baseline matches live hashes byte-for-byte
while read -r fn expected; do
  actual="$($PSQL -c "SELECT md5(prosrc) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='$fn'")"
  if [ "$actual" != "$expected" ]; then
    echo "FAIL hash mismatch for $fn: expected $expected got $actual" >&2
    exit 1
  fi
done < "$DIR/live-hashes.txt"
echo "ok baseline hashes match live"

# 2. Confirm baseline hides Jinbe (the reported problem)
base_jinbe="$($PSQL -c "SELECT count(*) FROM public.following_stores_cards('10000000-0000-0000-0000-000000000001') WHERE title='Jinbe Sold BuyNow'")"
[ "$base_jinbe" = "0" ] || { echo "FAIL expected baseline to hide sold Jinbe, got $base_jinbe" >&2; exit 1; }
echo "ok baseline hides sold item (reported gap)"

# 3. Apply candidate and run all checks
$PSQL -f "$DIR/apply.sql" >/dev/null
$PSQL -f "$DIR/test.sql"

# 4. Rollback and verify exact live hashes restored with zero records removed
$PSQL -f "$DIR/rollback.sql" >/dev/null
while read -r fn expected; do
  actual="$($PSQL -c "SELECT md5(prosrc) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='$fn'")"
  if [ "$actual" != "$expected" ]; then
    echo "FAIL rollback hash mismatch for $fn: expected $expected got $actual" >&2
    exit 1
  fi
done < "$DIR/live-hashes.txt"
echo "PASS rollback restores exact live functions"