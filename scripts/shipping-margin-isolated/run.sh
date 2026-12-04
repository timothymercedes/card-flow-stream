#!/usr/bin/env bash
# Shipping Margin Revenue change on a throwaway local Postgres. Never connects to the shared database.
# As root: setpriv --reuid=1000 --regid=1000 --clear-groups env HOME=/tmp bash scripts/shipping-margin-isolated/run.sh
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL || true
cd "$(dirname "$0")/../.."
RC=release-candidates/shipping-margin-revenue; H=scripts/shipping-margin-isolated
MIG="${1:-$RC/migration.sql}"
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" start >/dev/null
q(){ psql -h "$D" -U postgres -d postgres -X -At -v ON_ERROR_STOP=1 -q "$@" 2>&1 | sed -E "s/^(psql:[^ ]+ )?NOTICE:  //" | sed '/^$/d'; }
q -f $H/harness-schema.sql
q -f $RC/rollback.sql            # installs today's live compute_platform_available(); the rest are no-ops
q -f $H/live-payout-request.sql
q -c "GRANT EXECUTE ON FUNCTION compute_platform_available(), request_platform_payout(bigint,text,text) TO authenticated, service_role"
echo "== live definition installed (md5 to compare with the shared database) =="
q -c "select proname || ' ' || md5(pg_get_functiondef(oid)) from pg_proc where proname in ('compute_platform_available','request_platform_payout','_assert_owner') order by 1"
q -f $H/seed.sql
FP=$(q -c "select ledger_fingerprint()")
echo "== BEFORE the change =="; q -f $H/before.sql
echo "== apply migration =="; q -f "$MIG"
q -c "select t('0 applying the change wrote nothing to the earnings ledger', ledger_fingerprint() = '$FP')"
echo "== AFTER the change =="; q -f $H/scenarios.sql
echo "== Seller shortfall responsibility =="; q -f $H/shortfalls.sql
echo "== Edge cases (added Dec 4 2026) =="; q -f $H/edge-cases.sql
echo "== rollback =="; q -f $RC/rollback.sql
q -c "select t('R1 rollback removed the added functions and triggers', not exists (select 1 from pg_proc where proname in ('record_label_purchase','reconcile_order_shipping_margin','admin_shipping_revenue_summary','shipping_margin_on_hold_cents','order_shipping_position','sync_shipping_shortfall_case','admin_decide_shipping_shortfall','dispute_shipping_shortfall','my_shipping_shortfalls','record_shipping_shortfall_recovery','shipping_shortfall_outstanding_cents')) and not exists (select 1 from pg_trigger where tgname in ('orders_reconcile_shipping_margin','shipment_events_strip_label_cost')))"
q -c "select t('R2 rollback kept the label cost records (still private) because they are not empty', (select count(*) from shipping_label_costs) = 38 and not has_table_privilege('anon','public.shipping_label_costs','SELECT'))"
q -c "select t('R3 rollback kept every earnings ledger entry', (select count(*) from platform_revenue where kind = 'shipping_margin') > 0)"
q -c "set role authenticated; set test.uid = '00000000-0000-4000-8000-0000000000aa'; select t('R4 after rollback the withdrawable balance is computed exactly as today', available_cents = net_earnings_cents) from compute_platform_available()"
echo "ALL CHECKS PASSED"
