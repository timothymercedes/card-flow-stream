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
"${P[@]}" -f "$HERE/setup.sql" >/dev/null
"${P[@]}" -Atc "SELECT proname||' '||md5(prosrc) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('notify_user','notifications_validate_insert','get_notify_targets','order_cancellations_browser_guard') ORDER BY proname" | diff -u "$HERE/live-hashes.txt" -
echo 'ok the notice step, its checks and the cancellation guard are the live copies'
NOTICE_MD5=$("${P[@]}" -Atc "SELECT md5(string_agg(proname||' '||md5(prosrc), E'\n' ORDER BY proname)) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('notify_user','notifications_validate_insert','get_notify_targets')")
"${P[@]}" -At -v notice_md5="$NOTICE_MD5" -f "$HERE/preflight.sql" | tee "$D/pre"; ! grep -q STOP "$D/pre"
echo "preflight notice_md5=$NOTICE_MD5"
"${P[@]}" -f "$HERE/apply.sql" >/dev/null
"${P[@]}" -f "$HERE/test.sql" > "$D/out" 2>&1 || { cat "$D/out"; exit 3; }
sed -n 's/.*NOTICE:  //p' "$D/out"
N=$("${P[@]}" -Atc 'SELECT count(*) FROM results'); echo "after: $N checks pass"
# Production switch-off keeps every record and never blocks an order.
BEFORE=$("${P[@]}" -Atc "SELECT md5(string_agg(e::text, '|' ORDER BY e.id)) FROM order_staff_exceptions e")
"${P[@]}" -f "$HERE/recovery.sql" >/dev/null
"${P[@]}" -c "SET ROLE service_role; SELECT order_exceptions_sweep()" >/dev/null 2>"$D/err" && { echo 'FAIL switch-off left the hourly step runnable'; exit 4; }
grep -q 'permission denied' "$D/err"
"${P[@]}" -c "UPDATE orders SET status='shipped', shipped_at=now() WHERE order_number='TEST-9'" >/dev/null
[ "$("${P[@]}" -Atc "SELECT md5(string_agg(e::text, '|' ORDER BY e.id)) FROM order_staff_exceptions e")" = "$BEFORE" ] || { echo 'FAIL switch-off changed records'; exit 5; }
echo 'PASS switch-off stops the feature, keeps every case and lets orders save'
"${P[@]}" -f "$HERE/recovery-undo.sql" >/dev/null
"${P[@]}" -c "SET ROLE service_role; SELECT order_exceptions_sweep()" >/dev/null
echo 'PASS switching back on restores the hourly step'
"${P[@]}" -f "$HERE/rollback.sql" >/dev/null 2>"$D/err" && { echo 'FAIL full removal ran with cases present'; exit 6; }
grep -q 'use recovery.sql' "$D/err"; echo 'PASS full removal refuses while cases exist'
"${P[@]}" -c 'TRUNCATE order_staff_exceptions' >/dev/null
"${P[@]}" -f "$HERE/rollback.sql" >/dev/null
[ "$("${P[@]}" -Atc "SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('order_exception_outcome','staff_notify','order_exceptions_sweep','orders_close_staff_exceptions','staff_resolve_order_exception','order_cancellations_notify_staff')")" = 0 ]
echo 'PASS rehearsal-only removal leaves nothing behind'
