#!/usr/bin/env bash
set -euo pipefail
PG_BIN="$(dirname "$(readlink -f "$(command -v initdb)")")"
export PATH="$PG_BIN:$PATH"
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL
HERE="$(cd "$(dirname "$0")" && pwd)"
BASE="${PAYOUT_BASE:-$HERE/../payout-full-release}"
if [ "$(id -u)" = 0 ]; then
 W=$(mktemp -d); cp -R "$HERE"/. "$W"/; mkdir "$W/base"; cp "$BASE"/{setup,original,apply,restrictions}.sql "$W/base/"
 chown -R 1000:1000 "$W"; chmod 755 "$W"
 exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" PAYOUT_BASE="$W/base" bash "$W/run.sh"
fi
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
P=(psql -X -h "$D" -U postgres -d postgres -q -v ON_ERROR_STOP=1)
"${P[@]}" -c 'SET check_function_bodies = off' -f "$BASE/setup.sql" -f "$BASE/original.sql" -f "$BASE/apply.sql" -f "$BASE/restrictions.sql" -f "$HERE/setup.sql" >/dev/null
for f in "$HERE"/live-*.sql; do "${P[@]}" -f "$f" >/dev/null; done
HASHES="SELECT proname || ' ' || md5(prosrc) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('orders_protect_payouts','recalc_seller_trust','mark_envelope_mailed','confirm_envelope_received','release_order_funds','lock_order_funds') ORDER BY proname"
"${P[@]}" -Atc "$HASHES" > "$D/hashes"
diff -u "$HERE/live-hashes.txt" "$D/hashes"
"${P[@]}" -c 'CREATE TRIGGER trg_orders_protect_payouts AFTER UPDATE ON orders FOR EACH ROW EXECUTE FUNCTION orders_protect_payouts()' >/dev/null
"${P[@]}" -f "$HERE/scenarios.sql" >/dev/null
"${P[@]}" -f "$HERE/01-refund-lock-lifecycle.sql" -f "$HERE/02-untracked-completion.sql" -f "$HERE/03-trust-completion.sql" >/dev/null
"${P[@]}" -f "$HERE/scenarios-after.sql"
# Restore function baselines in rehearsal only; keep every fixture, completion and audit row.
BEFORE=$("${P[@]}" -Atc "SELECT md5(string_agg(to_jsonb(o)::text,',' ORDER BY id)) FROM orders o")
for f in "$HERE"/live-*.sql; do "${P[@]}" -f "$f" >/dev/null; done
AFTER=$("${P[@]}" -Atc "SELECT md5(string_agg(to_jsonb(o)::text,',' ORDER BY id)) FROM orders o")
[ "$BEFORE" = "$AFTER" ]
"${P[@]}" -Atc "$HASHES" > "$D/hashes"
diff -u "$HERE/live-hashes.txt" "$D/hashes"
echo 'PASS function rollback matches live hashes and preserves every isolated order'
