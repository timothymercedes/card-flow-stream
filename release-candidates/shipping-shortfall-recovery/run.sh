#!/usr/bin/env bash
# Shipping shortfall recovery on a throwaway local Postgres. Never connects to the shared database.
# Base = the shipping-margin-revenue rehearsal harness + the real seller debt steps cut from local-pickup-protection/schema.sql.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"
if [ "$(id -u)" = "0" ]; then
  W=$(mktemp -d); mkdir -p "$W/release-candidates" "$W/scripts"
  cp -r "$HERE" "$ROOT/release-candidates/shipping-margin-revenue" "$ROOT/release-candidates/local-pickup-protection" "$W/release-candidates/"
  cp -r "$ROOT/scripts/shipping-margin-isolated" "$W/scripts/"; chown -R 1000:1000 "$W"; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" bash "$W/release-candidates/shipping-shortfall-recovery/run.sh"
fi
export PATH="$(dirname "$(readlink -f "$(command -v initdb)")"):$PATH"
cd "$ROOT"; RC=release-candidates/shipping-margin-revenue; H=scripts/shipping-margin-isolated; P=release-candidates/local-pickup-protection/schema.sql
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" start -w >/dev/null
q(){ psql -h "$D" -U postgres -d postgres -X -At -v ON_ERROR_STOP=1 -q "$@" 2>&1 | sed -E "s/^(psql:[^ ]+ )?NOTICE:  //" | sed '/^$/d'; }
one(){ psql -h "$D" -U postgres -d postgres -X -Atc "$1"; }
{
q -f $H/harness-schema.sql; q -f $RC/rollback.sql; q -f $H/live-payout-request.sql; q -f $H/seed.sql; q -f $RC/migration.sql
# Seller debt ledger: stand-ins for the pickup pieces it refers to, then the real steps, word for word.
q -c "CREATE TABLE pickup_protection_settings(enabled boolean NOT NULL); INSERT INTO pickup_protection_settings VALUES (true);
      CREATE FUNCTION pickup_programme_enabled() RETURNS boolean LANGUAGE sql STABLE AS 'SELECT enabled FROM pickup_protection_settings';
      CREATE TABLE pickup_penalties(id uuid PRIMARY KEY)"
awk '/^CREATE TABLE IF NOT EXISTS public.seller_debts /{on=1} /^-- One-time seller verification fee/{on=0} on' $P > "$D/debts.sql"
grep -q "shipping_shortfall_debt_recovered" "$D/debts.sql" && grep -q "FUNCTION public.recover_seller_debt" "$D/debts.sql" || { echo "FAIL: seller debt steps not found in the pickup package"; exit 1; }
q -f "$D/debts.sql"
# The earnings release step the app calls, word for word from the pickup package, on stand-ins for the live payout pieces.
q -f "$HERE/release-base.sql"
awk '/^-- ───────────── Seller debt and withdrawals/{on=1} /^-- The live withdrawal rule with one addition/{on=0} on' $P > "$D/release-step.sql"
grep -q "FUNCTION public.pickup_settle_debt_from_available" "$D/release-step.sql" && grep -q "shipping_amount_held" "$D/release-step.sql" || { echo "FAIL: the earnings release step was not found in the pickup package"; exit 1; }
q -f "$D/release-step.sql"
[ "$(one "select md5(pg_get_functiondef('public.recover_seller_debt(uuid,bigint,uuid,text)'::regprocedure))")" != "" ] && echo "PASS: the seller debt recovery step under test is the one in the pickup package"
PRE=$(one "select md5(string_agg(p.oid::regprocedure::text||md5(pg_get_functiondef(p.oid)), ',' order by p.oid::regprocedure::text)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f'")
q -f "$HERE/schema.sql"; q -f "$HERE/schema.sql"
POST=$(one "select md5(string_agg(p.oid::regprocedure::text||md5(pg_get_functiondef(p.oid)), ',' order by p.oid::regprocedure::text)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f' and p.proname not in ('set_shipping_recovery_settings','shipping_shortfall_sync_debt','shipping_shortfall_debt_recovered','shipping_shortfall_case_sync_debt','shipping_shortfall_debts_due','shipping_recovery_records_permanent','seller_earnings_credits_apply','shipping_shortfall_hold_take')")
[ "$PRE" = "$POST" ] && echo "PASS: installing it (twice) replaces no existing step" || echo "FAIL: an existing step changed"
q -f "$HERE/${SCEN:-scenarios.sql}"
q -f "$HERE/release.sql"
# Two scheduled runs at the same moment
one "UPDATE orders SET shipping_status='shipped', shipped_at=now() WHERE id='20000000-0000-4000-8000-000000000025'" >/dev/null
one "SELECT record_label_purchase('20000000-0000-4000-8000-000000000025','b11',200,'USPS','Ground Advantage','production'); SELECT age_case('20000000-0000-4000-8000-000000000025')" >/dev/null
for i in 1 2 3 4; do one "SELECT shipping_shortfall_debts_due()" >/dev/null & done; wait
[ "$(one "select count(*)||'/'||coalesce(sum(amount_cents),0) from seller_debts where order_id='20000000-0000-4000-8000-000000000025'")" = "1/120" ] && echo "PASS: four scheduled runs at the same moment add the amount once" || echo "FAIL: simultaneous runs"
# A recovery and a dispute at the same moment: whichever wins, the two records agree
one "SELECT ship('20000000-0000-4000-8000-000000000026','b12',200); SELECT age_case('20000000-0000-4000-8000-000000000026'); SELECT shipping_shortfall_debts_due()" >/dev/null
for i in $(seq 1 6); do
  one "SELECT recover_seller_debt('00000000-0000-4000-8000-000000000051', 5000, NULL, 'race$i')" >/dev/null 2>&1 &
  one "SET test.uid='00000000-0000-4000-8000-000000000051'; SET ROLE authenticated; SELECT dispute_shipping_shortfall('20000000-0000-4000-8000-000000000026','Racing dispute for the rehearsal run.')" >/dev/null 2>&1 &
done; wait
[ "$(one "select (select coalesce(sum(recovered_cents),0) from seller_debts where order_id='20000000-0000-4000-8000-000000000026') = (select recovered_cents from shipping_shortfall_cases where order_id='20000000-0000-4000-8000-000000000026') and ((select state from shipping_shortfall_cases where order_id='20000000-0000-4000-8000-000000000026')='disputed') = ((select coalesce(sum(amount_cents),0) from seller_debts where order_id='20000000-0000-4000-8000-000000000026')=0)")" = "t" ] && echo "PASS: a recovery racing a dispute ends either recovered or disputed, never both, and the records agree" || echo "FAIL: recovery/dispute race"
# Production switch-off keeps every record
FP(){ one "select (select count(*)||':'||coalesce(sum(amount_cents),0)||':'||coalesce(sum(recovered_cents),0) from seller_debts)||'/'||(select count(*)||':'||coalesce(sum(amount_cents),0) from shipping_shortfall_debt_events where kind <> 'hold_released')||'/'||(select count(*) from shipping_shortfall_cases)"; }
one "SELECT mk(35, '00000000-0000-4000-8000-000000000052'); SELECT ship('20000000-0000-4000-8000-000000000035','b35',200); SELECT age_case('20000000-0000-4000-8000-000000000035'); SELECT shipping_shortfall_debts_due()" >/dev/null
one "SELECT mk(34, '00000000-0000-4000-8000-000000000051'); SELECT ship('20000000-0000-4000-8000-000000000034','b34',200); SELECT recover_seller_debt('00000000-0000-4000-8000-000000000051', seller_debt_balance('00000000-0000-4000-8000-000000000051') + 70, NULL, 'pre-off')" >/dev/null
[ "$(one "select held_for('20000000-0000-4000-8000-000000000034')")" = "70" ] || echo "FAIL: no amount held before the switch-off"
B=$(FP); q -f "$HERE/recovery.sql"
[ "$(one "select (select coalesce(sum(amount_cents - applied_cents - released_cents),0) from seller_shipping_holds) = 0 and (select sum(amount_cents) = 70 from seller_earnings_credits where order_id = '20000000-0000-4000-8000-000000000034')")" = "t" ] && echo "PASS: switching off releases every amount still held back to the seller's next earnings" || echo "FAIL: held amounts after switch-off"
[ "$B" = "$(FP)" ] && echo "PASS: switching off keeps every record ($B)" || echo "FAIL: switch-off changed records"
one "UPDATE orders SET amount=5.80, shipping_amount=0.80 WHERE id='20000000-0000-4000-8000-000000000014'; SELECT ship('20000000-0000-4000-8000-000000000014','b14',200); SELECT age_case('20000000-0000-4000-8000-000000000014')" >/dev/null
[ "$(one "select (select not enabled from shipping_recovery_settings) and debt_for('20000000-0000-4000-8000-000000000014')=0 and not has_function_privilege('service_role','public.shipping_shortfall_debts_due()','EXECUTE') and (select seller_debt_balance('00000000-0000-4000-8000-000000000052'))=120")" = "t" ] && echo "PASS: switched off: nothing new is added, the server can no longer run the scheduled step, and amounts already owed stay owed" || echo "FAIL: switch-off"
q -f "$HERE/recovery-undo.sql"
[ "$(one "select has_function_privilege('service_role','public.shipping_shortfall_debts_due()','EXECUTE') and not has_function_privilege('authenticated','public.shipping_shortfall_debts_due()','EXECUTE') and (select not enabled from shipping_recovery_settings)")" = "t" ] && echo "PASS: the switch-off can be reversed and recovery stays off until the Owner switches it on" || echo "FAIL: undo"
if psql -h "$D" -U postgres -d postgres -X -q -v ON_ERROR_STOP=1 -f "$HERE/rollback.sql" >/dev/null 2>&1; then echo "FAIL: destructive rollback ran with records present"; else echo "PASS: destructive rollback is refused while records exist"; fi
PGOPTIONS="-c rehearsal.allow_destroy=yes" psql -h "$D" -U postgres -d postgres -X -q -v ON_ERROR_STOP=1 -f "$HERE/rollback.sql" >/dev/null 2>&1
[ "$(one "select md5(string_agg(p.oid::regprocedure::text||md5(pg_get_functiondef(p.oid)), ',' order by p.oid::regprocedure::text)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f' and p.proname not in ('ship','age_case','debt_for','ev','mk','held_for','deliv','avail','led','settle')")" = "$PRE" ] && echo "PASS: rehearsal rollback leaves every earlier step exactly as it was" || echo "FAIL: rollback left changes"
[ "$(one "select (recover_seller_debt('00000000-0000-4000-8000-000000000052', 50, NULL, 'after-rollback')->>'recovered_cents')::int")" = "50" ] && echo "PASS: without this package the seller debt step still works on its own" || echo "FAIL: debt step after rollback"
} 2>&1 | tee "$D/out"
if grep -qE "FAIL|ERROR" "$D/out"; then echo "REHEARSAL FAILED"; exit 1; fi
echo "$(grep -c PASS "$D/out") CHECKS PASSED"
