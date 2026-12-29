#!/usr/bin/env bash
# One database with the order rules, the live order guards, the notice step and the cancellation guard together:
# proves parts 1 and 3 work side by side (a seller ships an overdue order through the repaired rule and the staff case
# closes), and that part 3 alone does not repair or disturb the order save failure.
set -euo pipefail
PG_BIN="$(dirname "$(readlink -f "$(command -v initdb)")")"; export PATH="$PG_BIN:$PATH"
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; RC="${RC:-$(dirname "$HERE")}"
if [ "$(id -u)" = 0 ]; then
 W=$(mktemp -d); mkdir -p "$W/rc"; for d in order-policy-repair staff-order-exceptions owner-approval-dec29; do cp -R "$RC/$d" "$W/rc/$d"; done; chown -R 1000:1000 "$W"; chmod 755 "$W"
 exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" RC="$W/rc" bash "$W/rc/owner-approval-dec29/combined.sh"
fi
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
P=(psql -X -h "$D" -U postgres -q -v ON_ERROR_STOP=1 -d postgres)
"${P[@]}" -f "$RC/staff-order-exceptions/setup.sql" >/dev/null
"${P[@]}" >/dev/null <<SQL
CREATE FUNCTION public.security_actor_active() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS \$\$ SELECT auth.uid() IS NOT NULL \$\$;
\i $RC/order-policy-repair/live-functions.sql
CREATE TRIGGER a_orders_seller_outcome_guard BEFORE UPDATE ON orders FOR EACH ROW EXECUTE FUNCTION orders_seller_outcome_guard();
CREATE TRIGGER trg_orders_guard_payout_fields BEFORE UPDATE ON orders FOR EACH ROW EXECUTE FUNCTION orders_guard_payout_fields();
CREATE TRIGGER trg_orders_restrict_client_update BEFORE UPDATE ON orders FOR EACH ROW EXECUTE FUNCTION orders_restrict_client_update();
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
GRANT UPDATE ON orders TO authenticated;
GRANT SELECT (tracking_number,carrier,shipped_at,payment_status,amount,description) ON orders TO authenticated;
\i $RC/order-policy-repair/baseline-policies.sql
SQL
SHIP="UPDATE orders SET status='shipped', tracking_number='9400111206213391123498', carrier='USPS', shipped_at=now() WHERE id='00000000-0000-4000-8000-000000000101'"
AS_SELLER="SET ROLE authenticated; SELECT set_config('test.uid','00000000-0000-4000-8000-000000000002',false), set_config('test.role','authenticated',false);"
"${P[@]}" -f "$RC/staff-order-exceptions/apply.sql" >/dev/null
"${P[@]}" -c "SET ROLE service_role; SELECT order_exceptions_sweep()" >/dev/null
[ "$("${P[@]}" -Atc "SELECT count(*) FROM order_staff_exceptions WHERE order_id='00000000-0000-4000-8000-000000000101' AND resolved_at IS NULL")" = 1 ]
if "${P[@]}" -c "$AS_SELLER $SHIP" >/dev/null 2>"$D/err"; then echo 'FAIL the save failure did not reproduce'; exit 3; fi
grep -q 'infinite recursion detected in policy for relation "orders"' "$D/err"
echo 'ok with part 3 alone the seller save still fails exactly as on the live site (part 3 neither repairs nor worsens it)'
"${P[@]}" -f "$RC/order-policy-repair/apply.sql" >/dev/null
"${P[@]}" -c "$AS_SELLER $SHIP" >/dev/null
[ "$("${P[@]}" -Atc "SELECT resolution FROM order_staff_exceptions WHERE order_id='00000000-0000-4000-8000-000000000101'")" = shipped ]
echo 'ok with parts 1 and 3 the seller ships the overdue order and its staff case closes at once'
if "${P[@]}" -c "$AS_SELLER UPDATE orders SET amount=1 WHERE id='00000000-0000-4000-8000-000000000101'" >/dev/null 2>"$D/err"; then echo 'FAIL price change allowed'; exit 4; fi
# This harness connects as the database owner, which the order guard trusts, so the refusal here comes from the repaired rule itself.
grep -q 'row-level security' "$D/err" || { cat "$D/err"; exit 6; }; echo 'ok the repaired rule alone still refuses a price change by the seller'
"${P[@]}" -c "$AS_SELLER UPDATE orders SET description='poisoned' WHERE id='00000000-0000-4000-8000-000000000108'" >/dev/null
[ "$("${P[@]}" -Atc "SELECT count(*) FROM orders WHERE id='00000000-0000-4000-8000-000000000108' AND description='poisoned'")" = 0 ]
echo 'ok a member cannot change another seller'"'"'s order'
echo 'PASS combined rehearsal'
