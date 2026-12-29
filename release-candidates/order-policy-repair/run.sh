#!/usr/bin/env bash
set -euo pipefail
PG_BIN="$(dirname "$(readlink -f "$(command -v initdb)")")"; export PATH="$PG_BIN:$PATH"
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then
 W=$(mktemp -d); cp -R "$HERE"/. "$W"/; chown -R 1000:1000 "$W"; chmod 755 "$W"
 exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" bash "$W/run.sh"
fi
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
P=(psql -X -h "$D" -U postgres -q -v ON_ERROR_STOP=1 -d postgres)
M=(psql -X -h "$D" -U authenticator -q -v ON_ERROR_STOP=1 -d postgres)
"${P[@]}" -f "$HERE/setup.sql" >/dev/null
HASH="SELECT proname||' '||md5(prosrc) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('orders_restrict_client_update','orders_seller_outcome_guard','orders_guard_payout_fields','orders_protect_payout_release','orders_shipping_snapshot_locked','orders_check_tracking_number','orders_guard_client_insert','orders_auction_round_guard') ORDER BY proname"
"${P[@]}" -Atc "$HASH" | diff -u "$HERE/live-hashes.txt" -
# The practice rules are the live rules: the same fingerprints the live preflight checks (read from live Dec 29 2026 20:14 UTC).
"${P[@]}" -At -v update_rules_md5=e7307f0b6fe53af826fcbf3347b62047 -v select_rules_md5=102ff7ea32ba2eeabc46555e855d21e2 -v guards_md5=701b0630afb644abc3624b61100ce252 -f "$HERE/preflight.sql" | tee "$D/pre"
if grep -q STOP "$D/pre"; then echo 'FAIL practice database differs from live'; exit 2; fi
PGOPTIONS='-c test.phase=before' "${M[@]}" -f "$HERE/test.sql"
"${P[@]}" -f "$HERE/apply.sql" >/dev/null
PGOPTIONS='-c test.phase=after' "${M[@]}" -v after=1 -f "$HERE/test.sql"
"${P[@]}" -f "$HERE/rollback.sql" >/dev/null
PGOPTIONS='-c test.phase=rollback' "${M[@]}" -f "$HERE/test.sql"
"${P[@]}" -Atc "$HASH" | diff -u "$HERE/live-hashes.txt" -
echo 'PASS unchanged guards, authorized/unauthorized cases and rollback; live failure reproduced before the repair and after the undo, gone after the repair'
