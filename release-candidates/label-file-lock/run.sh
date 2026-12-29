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
"${P[@]}" -f "$HERE/test.sql" > "$D/out" 2>&1 || { cat "$D/out"; exit 3; }
sed -n 's/.*NOTICE:  //p' "$D/out"
echo "after: $("${P[@]}" -Atc 'SELECT count(*) FROM results') checks pass"
# A failed storage write rolls back the scan/status too: never leave a verified package with an exposed file address.
"${P[@]}" -c "ALTER TABLE order_label_files ADD CONSTRAINT practice_fail CHECK (label_url NOT LIKE '%TEST-26%')" >/dev/null
"${P[@]}" -c "UPDATE orders SET status='shipped', shipped_at=now() WHERE order_number='TEST-26'" >/dev/null 2>"$D/err" && { echo 'FAIL kept-file failure did not roll back the save'; exit 4; }
grep -q 'practice_fail' "$D/err"
[ "$("${P[@]}" -Atc "SELECT status||' '||(label_url IS NOT NULL) FROM orders WHERE order_number='TEST-26'")" = "pending true" ] || { echo 'FAIL the failed save changed the order'; exit 4; }
echo 'PASS a failed kept-file write rolls back the save without exposing a verified label'
"${P[@]}" -c "ALTER TABLE order_label_files DROP CONSTRAINT practice_fail" >/dev/null
# Production switch-off keeps every record and lets orders save.
BEFORE=$("${P[@]}" -Atc "SELECT md5(string_agg(f::text,'|' ORDER BY order_id)) FROM order_label_files f")
"${P[@]}" -f "$HERE/recovery.sql" >/dev/null
"${P[@]}" -c "UPDATE orders SET packed_at=now() WHERE order_number='TEST-26'" >/dev/null
[ "$("${P[@]}" -Atc "SELECT md5(string_agg(f::text,'|' ORDER BY order_id)) FROM order_label_files f")" = "$BEFORE" ] || { echo 'FAIL switch-off changed records'; exit 5; }
"${P[@]}" -c "SET ROLE authenticated; SELECT me(11,'yes'); SELECT staff_authorize_label_reprint('00000000-0000-4000-8000-000000000123','x y z')" >/dev/null 2>"$D/err" && { echo 'FAIL switch-off left authorizing available'; exit 6; }
grep -q 'permission denied' "$D/err"; echo 'PASS switch-off keeps every record, stops new authorizations and lets orders save'
"${P[@]}" -f "$HERE/recovery-undo.sql" >/dev/null
"${P[@]}" -c "UPDATE orders SET status='shipped', shipped_at=now() WHERE order_number='TEST-26'" >/dev/null
[ "$("${P[@]}" -Atc "SELECT (label_url IS NULL) FROM orders WHERE order_number='TEST-26'")" = t ]; echo 'PASS switching back on resumes the lock'
"${P[@]}" -f "$HERE/rollback.sql" >/dev/null 2>"$D/err" && { echo 'FAIL full removal ran with records present'; exit 7; }
grep -q 'use recovery.sql' "$D/err"; echo 'PASS full removal refuses while records exist'
"${P[@]}" -c 'TRUNCATE order_label_files, order_label_reprints' >/dev/null
"${P[@]}" -f "$HERE/rollback.sql" >/dev/null
[ "$("${P[@]}" -Atc "SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('order_label_locked','orders_lock_label_file','staff_authorize_label_reprint')")" = 0 ]
echo 'PASS rehearsal-only removal leaves nothing behind'
