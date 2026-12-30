#!/usr/bin/env bash
set -euo pipefail
PG_BIN="$(dirname "$(readlink -f "$(command -v initdb)")")"; export PATH="$PG_BIN:$PATH"
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then
 W=$(mktemp -d); cp -R "$HERE"/. "$W"/; cp -R "$HERE/../staff-order-exceptions" "$W/staff-order-exceptions"; chown -R 1000:1000 "$W"; chmod 755 "$W"
 exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" bash "$W/run.sh"
fi
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
P=(psql -X -h "$D" -U postgres -q -v ON_ERROR_STOP=1 -d postgres)
"${P[@]}" -f "$HERE/setup.sql" >/dev/null
# The return escalation reuses the already-reviewed staff notification function and its exact notice helpers.
"${P[@]}" -f "$HERE/staff-order-exceptions/apply.sql" >/dev/null
"${P[@]}" -f "$HERE/preflight.sql" >/dev/null
"${P[@]}" -f "$HERE/apply.sql" >/dev/null
"${P[@]}" -f "$HERE/escalation.sql" >/dev/null
"${P[@]}" -f "$HERE/test.sql" > "$D/out" 2>&1 || { cat "$D/out"; exit 3; }
sed -n 's/.*NOTICE:  //p' "$D/out"
N=$("${P[@]}" -Atc 'SELECT count(*) FROM results'); echo "after: $N checks pass"
BEFORE=$("${P[@]}" -Atc "SELECT md5(string_agg(r::text,'|' ORDER BY r.id)) FROM order_returns r")
"${P[@]}" -f "$HERE/recovery.sql" >/dev/null
"${P[@]}" -c "SET ROLE authenticated; SELECT request_order_return('00000000-0000-4000-8000-000000000120','off')" >/dev/null 2>"$D/err" && { echo 'FAIL switch-off left requests open'; exit 4; }
grep -q 'permission denied' "$D/err"
"${P[@]}" -c "UPDATE orders SET status='shipped' WHERE order_number='TEST-2'" >/dev/null
[ "$("${P[@]}" -Atc "SELECT md5(string_agg(r::text,'|' ORDER BY r.id)) FROM order_returns r")" = "$BEFORE" ] || { echo 'FAIL switch-off changed return records'; exit 5; }
echo 'PASS switch-off stops the feature, keeps every return and lets orders save'
"${P[@]}" -f "$HERE/recovery-undo.sql" >/dev/null
"${P[@]}" -c "SET ROLE service_role; SELECT set_config('test.role','service_role',false); SELECT record_order_return_tracking('shp_return1','trk_return1','delivered',now())" >/dev/null
echo 'PASS switching back on restores the server steps'
"${P[@]}" -f "$HERE/rollback.sql" >/dev/null 2>"$D/err" && { echo 'FAIL full removal ran with returns present'; exit 6; }
grep -q 'use recovery.sql' "$D/err"; echo 'PASS full removal refuses while return records exist'
"${P[@]}" -c 'TRUNCATE order_returns' >/dev/null
"${P[@]}" -f "$HERE/rollback.sql" >/dev/null
[ "$("${P[@]}" -Atc "SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname LIKE 'order_return%' OR pronamespace='public'::regnamespace AND proname IN ('request_order_return','decide_order_return','escalate_order_return','record_order_return_label','record_order_return_tracking','record_order_return_refund')")" = 0 ]
echo 'PASS rehearsal-only removal leaves nothing behind'
