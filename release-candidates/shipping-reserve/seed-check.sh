#!/usr/bin/env bash
# Proves team-test-seed.sql on a fresh throwaway copy: the three shipping packages, the real seller debt and
# earnings release steps, twelve paid orders and no label records. Never connects to the shared database.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"
if [ "$(id -u)" = "0" ]; then
  W=$(mktemp -d); mkdir -p "$W/release-candidates" "$W/scripts"
  cp -r "$HERE" "$ROOT/release-candidates/shipping-margin-revenue" "$ROOT/release-candidates/local-pickup-protection" "$ROOT/release-candidates/shipping-shortfall-recovery" "$W/release-candidates/"
  cp -r "$ROOT/scripts/shipping-margin-isolated" "$W/scripts/"; chown -R 1000:1000 "$W"; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" bash "$W/release-candidates/shipping-reserve/seed-check.sh"
fi
export PATH="$(dirname "$(readlink -f "$(command -v initdb)")"):$PATH"
cd "$ROOT"; RC=release-candidates/shipping-margin-revenue; H=scripts/shipping-margin-isolated; P=release-candidates/local-pickup-protection/schema.sql; S=release-candidates/shipping-shortfall-recovery
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" start -w >/dev/null
q(){ psql -h "$D" -U postgres -d postgres -X -At -v ON_ERROR_STOP=1 -q "$@" 2>&1 | sed -E "s/^(psql:[^ ]+ )?NOTICE:  //" | sed '/^$/d'; }
one(){ psql -h "$D" -U postgres -d postgres -X -Atc "$1"; }
seed(){ psql -h "$D" -U postgres -d postgres -X -q -v ON_ERROR_STOP=1 -v team_test_copy=yes -f "$HERE/team-test-seed.sql" 2>&1; }
{
q -f $H/harness-schema.sql; q -f $RC/rollback.sql; q -f $H/live-payout-request.sql; q -f $RC/migration.sql
q -c "CREATE TABLE pickup_protection_settings(enabled boolean NOT NULL); INSERT INTO pickup_protection_settings VALUES (true);
      CREATE FUNCTION pickup_programme_enabled() RETURNS boolean LANGUAGE sql STABLE AS 'SELECT enabled FROM pickup_protection_settings';
      CREATE TABLE pickup_penalties(id uuid PRIMARY KEY)"
awk '/^CREATE TABLE IF NOT EXISTS public.seller_debts /{on=1} /^-- One-time seller verification fee/{on=0} on' $P > "$D/debts.sql"; q -f "$D/debts.sql"
q -f "$S/release-base.sql"
awk '/^-- ───────────── Seller debt and withdrawals/{on=1} /^-- The live withdrawal rule with one addition/{on=0} on' $P > "$D/release-step.sql"; q -f "$D/release-step.sql"
q -f "$S/schema.sql"; q -f "$HERE/schema.sql"
one "INSERT INTO listings VALUES ('10000000-0000-4000-8000-000000000001','marketplace');
     INSERT INTO user_roles(user_id, role) VALUES ('00000000-0000-4000-8000-0000000000aa','owner') ON CONFLICT DO NOTHING;
     INSERT INTO orders (id, buyer_id, seller_id, listing_id, amount, shipping_amount, payment_status, shipping_status, shipped_at, seller_payout_amount, carrier_delivered_at, payout_eligible_at)
     SELECT ('20000000-0000-4000-8000-0000000000' || n)::uuid, '00000000-0000-4000-8000-000000000061', ('00000000-0000-4000-8000-00000000005' || (1 + n % 3))::uuid, '10000000-0000-4000-8000-000000000001',
            26.00, 6.00, 'paid', 'shipped', now() - interval '1 day', 100, now() - interval '5 hours', now() - interval '1 minute' FROM generate_series(60, 70) n" >/dev/null
seed >/dev/null && echo "FAIL: added with fewer than twelve paid orders" || echo "PASS: with fewer than twelve paid test orders nothing is added"
one "INSERT INTO orders (id, buyer_id, seller_id, listing_id, amount, shipping_amount, payment_status) VALUES ('20000000-0000-4000-8000-000000000071','00000000-0000-4000-8000-000000000061','00000000-0000-4000-8000-000000000051','10000000-0000-4000-8000-000000000001',26.00,6.00,'paid')" >/dev/null
OUT=$(seed) && echo "PASS: the team test records are added on a fresh copy" || { echo "FAIL: seed did not run"; echo "$OUT" | tail -4; }
one "select set_config('test.uid','00000000-0000-4000-8000-0000000000aa',false)" >/dev/null
U="set test.uid='00000000-0000-4000-8000-0000000000aa';"
chk(){ [ "$(psql -h "$D" -U postgres -d postgres -X -Atc "$U select $2" | tail -1)" = "t" ] && echo "PASS: $1" || { echo "FAIL: $1"; psql -h "$D" -U postgres -d postgres -X -Atc "$U select (select count(*) filter (where earned_cents > 0)||'/'||count(*) filter (where not shipped) from admin_shipping_reserve_entries())||' '||(select count(*)||'/'||count(*) filter (where state = 'disputed')||'/'||count(*) filter (where platform_share_cents > 0)||'/'||string_agg(state, ',') from shipping_shortfall_cases)"; }; }
chk "twelve orders carry label records and every line proves itself (collected - label cost + recovered = earned - label money still out + not yet recognised)" "count(*) = 12 and bool_and(collected_cents - label_cost_cents + recovered_cents = earned_cents - outstanding_cents + unrecognised_cents) from admin_shipping_reserve_entries()"
chk "the records cover surplus, a pending package, shortfalls, a dispute under review, a decision, a carrier adjustment and refunds" "(select count(*) filter (where earned_cents > 0) >= 3 and count(*) filter (where not shipped) = 1 from admin_shipping_reserve_entries()) and (select count(*) >= 4 and count(*) filter (where state = 'disputed') = 1 and count(*) filter (where platform_share_cents > 0) >= 1 from shipping_shortfall_cases) and (select count(*) filter (where kind = 'refund_confirmed') = 2 and count(*) filter (where kind = 'adjusted') = 1 from shipping_label_cost_events)"
chk "the real release ran: an amount owed was recovered from that seller's earnings, an amount inside the dispute time is held, and the corrected deduction went back" "(select coalesce(sum(amount_cents),0) > 0 from payout_ledger_events where reason = 'seller_debt_recovered') and (select coalesce(sum(amount_cents),0) > 0 from payout_ledger_events where reason = 'shipping_amount_held') and (select coalesce(sum(amount_cents),0) > 0 from payout_ledger_events where reason = 'shipping_amount_returned')"
chk "the Owner's balances agree with the earnings ledger and nothing can be withdrawn while withdrawals are off" "(admin_shipping_reserve_position()->>'earned_cents') = (admin_shipping_reserve_position()->>'expected_cents') and (select not withdrawals_enabled from shipping_reserve_settings)"
seed >/dev/null && echo "FAIL: added twice" || echo "PASS: the team test records cannot be added twice"
} 2>&1 | tee "$D/out"
if grep -qE "FAIL|ERROR" "$D/out"; then echo "SEED CHECK FAILED"; exit 1; fi
echo "$(grep -c PASS "$D/out") CHECKS PASSED"
