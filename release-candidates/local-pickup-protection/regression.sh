#!/usr/bin/env bash
# Marketplace checkout and Live Auction settlement regression for the Local Pickup Protection package.
# Builds two throwaway copies of the live database STRUCTURE (snapshot of Dec 5 2026 from security-order-addresses, no live rows)
# plus the live pickup codes (0191). Copy "before" stops there; copy "after" also gets this package, switched ON.
# The same real payment, bidding, delivery, payout and refund steps then run on both, and every row of every table is compared.
# Never contacts the shared database.
set -uo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"
if [ "$(id -u)" = "0" ]; then
  W=$(mktemp -d); mkdir -p "$W/release-candidates"
  cp -r "$HERE" "$ROOT/release-candidates/local-pickup" "$ROOT/release-candidates/security-order-addresses" "$W/release-candidates/"; mkdir -p "$W/drizzle/migrations"; cp "$ROOT/drizzle/migrations/0178_order_vault_ownership.sql" "$W/drizzle/migrations/"
  chown -R 1000:1000 "$W"; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" bash "$W/release-candidates/local-pickup-protection/regression.sh"
fi
export PATH="$(dirname "$(readlink -f "$(command -v initdb)")"):$PATH"
cd "$HERE"; SOA=../security-order-addresses
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses='' -c max_connections=60" -l "$D/log" -w start >/dev/null
P(){ local db=$1; shift; psql -X -q -h "$D" -U postgres -d "$db" "$@"; }
P postgres -v ON_ERROR_STOP=1 -f $SOA/harness-pre.sql
gunzip -c $SOA/snapshot-tables.sql.gz > "$D/tables.sql"; gunzip -c $SOA/snapshot-functions.sql.gz > "$D/functions.sql"
for pass in 1 2; do
  P postgres -f "$D/tables.sql" >/dev/null 2>&1 || true
  PGOPTIONS='-c check_function_bodies=off' P postgres -f "$D/functions.sql" >/dev/null 2>&1 || true
done
P postgres -v ON_ERROR_STOP=1 -f $SOA/snapshot-orders-rules.sql
P postgres -v ON_ERROR_STOP=1 -f $SOA/harness-post.sql
P postgres -v ON_ERROR_STOP=1 -f ../local-pickup/schema.sql >/dev/null 2>&1 || { echo "FAIL: the live pickup codes (0191) did not apply to the copy"; exit 1; }
echo "copy of live structure: $(P postgres -Atc "select (select count(*) from pg_tables where schemaname='public')||' tables, '||(select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public')||' steps, '||(select count(*) from pg_trigger where tgrelid='public.orders'::regclass and not tgisinternal)||' order rules'")"
# The two live rules on withdrawal requests (read from the live database Dec 11 2026); the structure snapshot carries rules for orders only.
P postgres -v ON_ERROR_STOP=1 -c "CREATE TRIGGER trg_payout_requires_verification BEFORE INSERT ON public.payout_requests FOR EACH ROW EXECUTE FUNCTION assert_seller_verified_for_payout(); CREATE TRIGGER trg_payout_within_balance BEFORE INSERT ON public.payout_requests FOR EACH ROW EXECUTE FUNCTION assert_payout_within_available_balance()"
[ "$(P postgres -Atc "select md5(pg_get_functiondef('public.assert_payout_within_available_balance()'::regprocedure))")" = "ba976e775f97a820cddee678b78b7a96" ] && echo "PASS: the withdrawal rule in the copy is the one running live" || echo "FAIL: the withdrawal rule in the copy differs from live"
P postgres -c "CREATE DATABASE before TEMPLATE postgres" -c "CREATE DATABASE after TEMPLATE postgres"
if P after -v ON_ERROR_STOP=1 -f schema.sql >"$D/apply.log" 2>&1 && P after -v ON_ERROR_STOP=1 -f schema.sql >>"$D/apply.log" 2>&1; then
  echo "PASS: the package applies twice, cleanly, on the copy of the live structure"
else echo "FAIL: the package did not apply on the copy of the live structure"; grep -E "ERROR" "$D/apply.log" | head -5; exit 1; fi
P after -v ON_ERROR_STOP=1 -c "UPDATE pickup_protection_settings SET enabled = true"
norm(){ perl -pe 's/(?!00000000-0000-0000-0000-)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/UUID/g; s/20[0-9]{2}-[0-9]{2}-[0-9]{2}[T ][0-9:.]+(\+[0-9:]+|Z)?/TS/g; s/PB-[0-9]+/PB-N/g; s/psql:[^ ]+:[0-9]+: //'; }
for db in before after; do
  P $db -At -f regression-scenarios.sql 2>&1 | norm > "$D/$db.out"
  P $db -At -f regression-fingerprint.sql 2>&1 | grep -vE "^(pickup_|compensation_|verification_fund_|seller_debt|seller_verification_fees|order_pickup_(details|appointments|events|cases))" > "$D/$db.fp"
done
[ -n "${SHOW:-}" ] && { cat "$D/after.out"; cat "$D/after.fp"; }
N=$(grep -c "^STEP" "$D/before.out"); E=$(grep -c "ERROR" "$D/before.out")
[ "$N" -ge 20 ] && echo "PASS: $N payment, bidding, delivery, payout and refund steps ran on the copy ($E of them are refusals the live rules give on purpose)" || echo "FAIL: only $N steps ran"
for want in "STEP marketplace payment.*orders_paid\": 2" "STEP marketplace payment replay.*duplicate\": true" "STEP live buy now.*instant_win\": true" "STEP live buy now replay.*already_finalized\": true" "STEP live round closes.*order_id" "STEP live order paid -> paid/"; do
  grep -qE "$want" "$D/before.out" && echo "PASS: the live rules behave as expected on the copy: $(echo "$want" | sed -E "s/^STEP ([a-z ]+).*/\1/")" || echo "FAIL: scenario did not behave as the live rules should: $want"
done
if diff "$D/before.out" "$D/after.out" >"$D/out.diff"; then echo "PASS: every step answers exactly the same with the package installed and switched on"; else echo "FAIL: a step answers differently with the package"; head -10 "$D/out.diff" | cut -c1-400; fi
if diff "$D/before.fp" "$D/after.fp" >"$D/fp.diff"; then echo "PASS: every row in every existing table is identical afterwards ($(wc -l < "$D/before.fp") tables with records: orders, revenue, commission, payouts, bids, receipts, notices, audit)"; else echo "FAIL: records differ with the package"; head -10 "$D/fp.diff"; fi
[ "$(P after -Atc "select (select count(*) from order_pickup_details)+(select count(*) from compensation_ledger)+(select count(*) from seller_debts)+(select count(*) from verification_fund_ledger)+(select count(*) from pickup_penalties)")" = "0" ] && echo "PASS: Marketplace and Live activity wrote nothing into the pickup, wallet, debt or fund records" || echo "FAIL: ordinary sales wrote pickup records"

# One whole pickup sale with every live order rule on, plus the live Vault ownership step (migration 0178).
P postgres -c "CREATE DATABASE pk TEMPLATE postgres"
P pk -v ON_ERROR_STOP=1 -f schema.sql >/dev/null 2>&1 || echo "FAIL: package did not apply for the pickup sale run"
P pk -c "ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS vault_offer_id uuid" >/dev/null 2>&1
P pk -f "$ROOT/drizzle/migrations/0178_order_vault_ownership.sql" >"$D/0178.log" 2>&1 || true
P pk -At -f regression-pickup.sql 2>&1 | norm > "$D/pk.out"
[ -n "${SHOW:-}" ] && { cat "$D/pk.out"; grep ERROR "$D/0178.log" | head -5; }
grep -q "ERROR" "$D/pk.out" && [ "$(grep -c "ERROR" "$D/pk.out")" != "1" ] && { echo "FAIL: a pickup step was refused by a live order rule"; grep ERROR "$D/pk.out" | head -5 | cut -c1-300; }
for want in "STEP pickup unpaid order -> pending/pending/true/true" "STEP pickup price -> 22850" "STEP pickup paid -> false" "STEP pickup paid replay -> true" "STEP pickup order after payment -> paid/10(\.0+)?/190(\.0+)?/700/22850" "STEP pickup stock -> 1 of 1" "STEP pickup vault before handover -> 1/awaiting_delivery/private/Pickup regression card" "STEP pickup second buyer -> ERROR: .*already" "STEP pickup handover -> true" "STEP pickup order after handover -> delivered/delivered/true/true" "STEP pickup vault after handover -> 1/owned/true" "STEP pickup revenue ledger untouched by test payment -> 0"; do
  grep -qE "$want" "$D/pk.out" && echo "PASS: pickup sale under the live order rules: $(echo "$want" | sed -E "s/^STEP pickup ([a-z ]+) ->.*/\1/")" || echo "FAIL: pickup sale under the live order rules: $want"
done
