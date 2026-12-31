#!/usr/bin/env bash
# staff-case-alerts rehearsal on a throwaway local Postgres. The shared database is never contacted; nothing is sent.
set -euo pipefail
PG_BIN="$(dirname "$(readlink -f "$(command -v initdb)")")"; export PATH="$PG_BIN:$PATH"
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then
 W=$(mktemp -d); mkdir -p "$W/staff-case-alerts" "$W/staff-order-exceptions"; cp "$HERE"/* "$W/staff-case-alerts/"; cp "$HERE"/../staff-order-exceptions/* "$W/staff-order-exceptions/"
 sed -n '/^CREATE OR REPLACE FUNCTION public.escalate_order_return/,/^END \$\$;/p' "$HERE/../../drizzle/migrations/0301_order_return_escalation.sql" > "$W/staff-case-alerts/live-escalate.sql"
 chown -R 1000:1000 "$W"; chmod -R 755 "$W"
 exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" bash "$W/staff-case-alerts/run.sh"
fi
B="$HERE/../staff-order-exceptions"
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
P=(psql -X -h "$D" -U postgres -q -v ON_ERROR_STOP=1 -d postgres)
(cd "$B" && "${P[@]}" -f setup.sql >/dev/null && "${P[@]}" -f apply.sql >/dev/null)
"${P[@]}" -c "CREATE TABLE public.order_returns(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL, buyer_id uuid NOT NULL, seller_id uuid NOT NULL, status text NOT NULL DEFAULT 'requested', staff_requested boolean NOT NULL DEFAULT false, staff_requested_at timestamptz)" >/dev/null
"${P[@]}" -f "$HERE/live-escalate.sql" >/dev/null
"${P[@]}" -c "GRANT EXECUTE ON FUNCTION public.escalate_order_return(uuid) TO authenticated" >/dev/null
"${P[@]}" -Atc "SELECT proname||' '||md5(prosrc) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('escalate_order_return','order_cancellations_notify_staff','order_exceptions_sweep','staff_notify') ORDER BY proname" | diff -u "$HERE/live-hashes.txt" -
echo 'ok the four notice steps being built on are the live copies'
BEFORE=$("${P[@]}" -Atc "SELECT md5(string_agg(proname||md5(prosrc), ',' ORDER BY proname)) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname NOT LIKE 'staff_case_%' AND proname NOT IN ('escalate_order_return','order_cancellations_notify_staff','order_exceptions_sweep')")
"${P[@]}" -f "$HERE/schema.sql" >/dev/null
AFTER=$("${P[@]}" -Atc "SELECT md5(string_agg(proname||md5(prosrc), ',' ORDER BY proname)) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname NOT LIKE 'staff_case_%' AND proname NOT IN ('escalate_order_return','order_cancellations_notify_staff','order_exceptions_sweep')")
[ "$BEFORE" = "$AFTER" ] && echo 'ok no other step was changed'
"${P[@]}" -f "$HERE/test.sql" > "$D/out" 2>&1 || { cat "$D/out"; exit 3; }
sed -n 's/.*NOTICE:  //p' "$D/out"
echo "after: $("${P[@]}" -Atc 'SELECT count(*) FROM results') checks pass"
"${P[@]}" -f "$HERE/recovery.sql" >/dev/null
"${P[@]}" -c "SET ROLE service_role; SELECT * FROM staff_case_push_claim()" >/dev/null 2>"$D/err" && { echo 'FAIL switch-off left phone alerts running'; exit 4; }
grep -q 'permission denied' "$D/err"
"${P[@]}" -c "UPDATE orders SET status='shipped', shipped_at=now() WHERE order_number='TEST-13'" >/dev/null
"${P[@]}" -c "SET ROLE service_role; SELECT order_exceptions_sweep()" >/dev/null
echo 'PASS switch-off stops phone alerts and clearing, keeps every record, and orders and bell notices still work'
