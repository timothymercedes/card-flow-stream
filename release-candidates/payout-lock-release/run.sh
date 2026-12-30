#!/usr/bin/env bash
# Rehearsal on a throwaway database. Reuses the staff-order-exceptions practice setup (live order table, notice step, roles).
set -euo pipefail
PG_BIN="$(dirname "$(readlink -f "$(command -v initdb)")")"; export PATH="$PG_BIN:$PATH"
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; BASE="${BASE:-$HERE/../staff-order-exceptions}"
if [ "$(id -u)" = 0 ]; then
 W=$(mktemp -d); mkdir "$W/a" "$W/b"; cp -R "$HERE"/. "$W/a"/; cp -R "$BASE"/. "$W/b"/; chown -R 1000:1000 "$W"; chmod -R a+rX "$W"
 exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" BASE="$W/b" bash "$W/a/run.sh"
fi
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
P=(psql -X -h "$D" -U postgres -q -v ON_ERROR_STOP=1 -d postgres)
"${P[@]}" -f "$BASE/setup.sql" >/dev/null
"${P[@]}" -f "$BASE/apply.sql" >/dev/null
"${P[@]}" -f "$HERE/setup-extra.sql" >/dev/null
"${P[@]}" -At -f "$HERE/preflight.sql" | tee "$D/pre"; ! grep -q STOP "$D/pre"
"${P[@]}" -f "$HERE/apply.sql" >/dev/null
"${P[@]}" -c 'TRUNCATE results' >/dev/null
N0=$("${P[@]}" -Atc 'SELECT count(*) FROM notifications')
"${P[@]}" -v n0="$N0" -f "$HERE/test.sql" > "$D/out" 2>&1 || { cat "$D/out"; exit 3; }
sed -n 's/.*NOTICE:  //p' "$D/out"
echo "after: $("${P[@]}" -Atc 'SELECT count(*) FROM results') checks pass"
# Production switch-off keeps every record and stops new releases; switching back on resumes them.
BEFORE=$("${P[@]}" -Atc "SELECT md5(string_agg(l::text,'|' ORDER BY l.id)) FROM payout_locks l")
"${P[@]}" -f "$HERE/recovery.sql" >/dev/null
"${P[@]}" -c "SET ROLE authenticated; SELECT me(11,'yes'); SELECT staff_release_payout_lock('00000000-0000-4000-8000-000000000934','refund settled')" >/dev/null 2>"$D/err" && { echo 'FAIL switch-off left releasing available'; exit 5; }
grep -q 'permission denied' "$D/err"
[ "$("${P[@]}" -Atc "SELECT md5(string_agg(l::text,'|' ORDER BY l.id)) FROM payout_locks l")" = "$BEFORE" ] || { echo 'FAIL switch-off changed records'; exit 5; }
[ "$("${P[@]}" -Atc "SELECT count(*) FROM admin_action_log WHERE action='payout_lock_released'")" = 5 ]
echo 'PASS switch-off keeps every lock and every release record and stops new releases'
"${P[@]}" -f "$HERE/recovery-undo.sql" >/dev/null
[ "$("${P[@]}" -Atc "SET ROLE authenticated; SELECT me(11,'yes'); SELECT staff_release_payout_lock('00000000-0000-4000-8000-000000000934','refund settled')" | tail -1)" = t ]
echo 'PASS switching back on resumes releases'
# Prevention: confirmed refunds and removed orders close their own refund locks.
"${P[@]}" -c 'TRUNCATE results' >/dev/null
"${P[@]}" -f "$HERE/prevent.sql" >/dev/null
"${P[@]}" -f "$HERE/prevent-test.sql" > "$D/out2" 2>&1 || { cat "$D/out2"; exit 8; }
sed -n 's/.*NOTICE:  //p' "$D/out2"
echo "prevention: $("${P[@]}" -Atc 'SELECT count(*) FROM results') checks pass"
"${P[@]}" -f "$HERE/prevent-undo.sql" >/dev/null
[ "$("${P[@]}" -Atc "SELECT count(*) FROM pg_trigger WHERE tgname='zz_orders_release_settled_locks'")" = 0 ]; echo 'PASS prevention switch-off leaves records as they are'
"${P[@]}" -f "$HERE/rollback.sql" >/dev/null 2>"$D/err" && { echo 'FAIL full removal ran with records present'; exit 7; }
grep -q 'use recovery.sql' "$D/err"; echo 'PASS full removal refuses while release records exist'
"${P[@]}" -c "DELETE FROM admin_action_log WHERE action='payout_lock_released'" >/dev/null
"${P[@]}" -f "$HERE/rollback.sql" >/dev/null
[ "$("${P[@]}" -Atc "SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('payout_lock_holds_money','staff_release_payout_lock')")" = 0 ]
echo 'PASS rehearsal-only removal leaves nothing behind'
