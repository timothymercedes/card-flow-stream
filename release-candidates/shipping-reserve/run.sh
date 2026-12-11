#!/usr/bin/env bash
# Shipping Reserve on a throwaway local Postgres. Never connects to the shared database.
# Base = the shipping-margin-revenue harness, the real seller debt steps from local-pickup-protection, the
# shipping-shortfall-recovery package and its scenarios (so the reserve is checked against real recovery records).
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"
if [ "$(id -u)" = "0" ]; then
  W=$(mktemp -d); mkdir -p "$W/release-candidates" "$W/scripts"
  cp -r "$HERE" "$ROOT/release-candidates/shipping-margin-revenue" "$ROOT/release-candidates/local-pickup-protection" "$ROOT/release-candidates/shipping-shortfall-recovery" "$W/release-candidates/"
  cp -r "$ROOT/scripts/shipping-margin-isolated" "$W/scripts/"; chown -R 1000:1000 "$W"; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" bash "$W/release-candidates/shipping-reserve/run.sh"
fi
export PATH="$(dirname "$(readlink -f "$(command -v initdb)")"):$PATH"
cd "$ROOT"; RC=release-candidates/shipping-margin-revenue; H=scripts/shipping-margin-isolated; P=release-candidates/local-pickup-protection/schema.sql; S=release-candidates/shipping-shortfall-recovery
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" start -w >/dev/null
q(){ psql -h "$D" -U postgres -d postgres -X -At -v ON_ERROR_STOP=1 -q "$@" 2>&1 | sed -E "s/^(psql:[^ ]+ )?NOTICE:  //" | sed '/^$/d'; }
one(){ psql -h "$D" -U postgres -d postgres -X -Atc "$1"; }
HASH="select md5(string_agg(p.oid::regprocedure::text||md5(pg_get_functiondef(p.oid)), ',' order by p.oid::regprocedure::text)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f' and p.proname not in ('pos','mk8','set_shipping_reserve_withdrawals','admin_shipping_reserve_entries','admin_shipping_reserve_position','request_shipping_reserve_withdrawal')"
{
q -f $H/harness-schema.sql; q -f $RC/rollback.sql; q -f $H/live-payout-request.sql; q -f $H/seed.sql; q -f $RC/migration.sql
q -c "CREATE TABLE pickup_protection_settings(enabled boolean NOT NULL); INSERT INTO pickup_protection_settings VALUES (true);
      CREATE FUNCTION pickup_programme_enabled() RETURNS boolean LANGUAGE sql STABLE AS 'SELECT enabled FROM pickup_protection_settings';
      CREATE TABLE pickup_penalties(id uuid PRIMARY KEY)"
awk '/^CREATE TABLE IF NOT EXISTS public.seller_debts /{on=1} /^-- One-time seller verification fee/{on=0} on' $P > "$D/debts.sql"
q -f "$D/debts.sql"; q -f "$S/schema.sql"
q -f "$S/scenarios.sql" | grep -E "FAIL|ERROR" || echo "PASS: the shipping recovery scenarios this builds on all pass"
PRE=$(one "$HASH"); PAY=$(one "select md5(pg_get_functiondef('public.request_platform_payout(bigint,text,text)'::regprocedure))||md5(pg_get_functiondef('public.compute_platform_available()'::regprocedure))")
q -f "$HERE/schema.sql"; q -f "$HERE/schema.sql"
[ "$PRE" = "$(one "$HASH")" ] && [ "$PAY" = "$(one "select md5(pg_get_functiondef('public.request_platform_payout(bigint,text,text)'::regprocedure))||md5(pg_get_functiondef('public.compute_platform_available()'::regprocedure))")" ] && echo "PASS: installing it (twice) replaces no existing step; the general withdrawal and its limit are untouched" || echo "FAIL: an existing step changed"
q -f "$HERE/scenarios.sql"
# Two Owner requests at the same moment for the same available amount
one "INSERT INTO orders (id, buyer_id, seller_id, listing_id, amount, shipping_amount, payment_status) VALUES ('20000000-0000-4000-8000-000000000047','00000000-0000-4000-8000-000000000061','00000000-0000-4000-8000-000000000051','10000000-0000-4000-8000-000000000001',13.00,8.00,'paid'); SELECT ship('20000000-0000-4000-8000-000000000047','r47',500)" >/dev/null
for i in 1 2 3 4; do one "SET test.uid='00000000-0000-4000-8000-0000000000aa'; SET ROLE authenticated; SELECT request_shipping_reserve_withdrawal(300, 'platform_bank', 'race')" >/dev/null 2>&1 & done; wait
[ "$(one "select count(*) from platform_payouts where notes='race'")" = "1" ] && echo "PASS: four Owner requests at the same moment for the same \$3.00 create one withdrawal" || echo "FAIL: simultaneous withdrawals"
# The team test records are refused here (seed-check.sh proves them on a fresh copy)
[ "$(psql -h "$D" -U postgres -d postgres -X -At -f "$HERE/team-test-seed.sql" 2>&1 | grep -c REFUSED)" = "1" ] && [ "$(one "select count(*) from shipping_label_costs where transaction_id like 'teamtest-%'")" = "0" ] && echo "PASS: the team test records are refused without the explicit team-test confirmation" || echo "FAIL: seed confirmation"
psql -h "$D" -U postgres -d postgres -X -q -v ON_ERROR_STOP=1 -v team_test_copy=yes -f "$HERE/team-test-seed.sql" >/dev/null 2>&1 && echo "FAIL: the team test records were added although other label records exist" || echo "PASS: the team test records are refused where label records it did not make already exist"
# Production switch-off keeps every record
FP(){ one "select (select count(*)||':'||coalesce(sum(amount_cents),0) from platform_payouts)||'/'||(select count(*) from shipping_label_costs)||'/'||(select count(*) from shipping_shortfall_debt_events)"; }
B=$(FP); q -f "$HERE/recovery.sql"
[ "$B" = "$(FP)" ] && [ "$(one "select not withdrawals_enabled and not has_function_privilege('authenticated','public.request_shipping_reserve_withdrawal(bigint,text,text)','EXECUTE') from shipping_reserve_settings")" = "t" ] && echo "PASS: switching off stops withdrawals and keeps every record ($B)" || echo "FAIL: switch-off"
q -f "$HERE/recovery-undo.sql"
[ "$(one "select not withdrawals_enabled and has_function_privilege('authenticated','public.request_shipping_reserve_withdrawal(bigint,text,text)','EXECUTE') from shipping_reserve_settings")" = "t" ] && echo "PASS: the switch-off can be reversed and withdrawals stay off until the Owner switches them on" || echo "FAIL: undo"
if psql -h "$D" -U postgres -d postgres -X -q -v ON_ERROR_STOP=1 -f "$HERE/rollback.sql" >/dev/null 2>&1; then echo "FAIL: destructive rollback ran with records present"; else echo "PASS: destructive rollback is refused while records exist"; fi
PGOPTIONS="-c rehearsal.allow_destroy=yes" psql -h "$D" -U postgres -d postgres -X -q -v ON_ERROR_STOP=1 -f "$HERE/rollback.sql" >/dev/null 2>&1
[ "$PRE" = "$(one "$HASH")" ] && [ "$(one "select count(*) from information_schema.columns where table_name='platform_payouts' and column_name='fund'")" = "0" ] && echo "PASS: rehearsal rollback leaves every earlier step and the payouts table exactly as they were" || echo "FAIL: rollback left changes"
} 2>&1 | tee "$D/out"
if grep -qE "FAIL|ERROR" "$D/out"; then echo "REHEARSAL FAILED"; exit 1; fi
echo "$(grep -c PASS "$D/out") CHECKS PASSED"
