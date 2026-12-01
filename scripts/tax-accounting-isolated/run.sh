#!/usr/bin/env bash
# Stage 1 tax-accounting change on a throwaway local Postgres. Never connects to the shared database.
# As root: setpriv --reuid=1000 --regid=1000 --clear-groups env HOME=/tmp bash scripts/tax-accounting-isolated/run.sh
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL || true
cd "$(dirname "$0")/../.."
RC=release-candidates/tax-accounting-separation; H=scripts/tax-accounting-isolated
MIG="${1:-$RC/migration.sql}"
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" start >/dev/null
q(){ psql -h "$D" -U postgres -d postgres -X -At -v ON_ERROR_STOP=1 -q "$@" 2>&1 | sed -E "s/^(psql:[^ ]+ )?NOTICE:  //" | sed '/^$/d'; }
q -f $H/harness-schema.sql
q -f $RC/rollback.sql            # rollback.sql holds today's live definitions
q -f $H/live-payout-request.sql
echo "== live definitions installed (md5 to compare with the shared database) =="
q -At -c "select proname || ' ' || md5(pg_get_functiondef(oid)) from pg_proc where proname in ('compute_platform_available','admin_revenue_by_period','request_platform_payout','_assert_owner') order by 1"
q -f $H/seed.sql
FP=$(q -At -c "select ledger_fingerprint()")
echo "== BEFORE the change =="; q -f $H/before.sql
echo "== apply migration =="; q -f "$MIG"
echo "== AFTER the change =="; q -f $H/after.sql
q -c "select t('26 migration changed no ledger row (same count and checksum)', ledger_fingerprint() = '$FP')"
q -c "select t('27 no payout row was created or changed by the migration', (select count(*) from platform_payouts) = 0)"
echo "== rollback =="; q -f $RC/rollback.sql; q -f $H/before.sql
q -c "select t('28 rollback removed the added functions', not exists (select 1 from pg_proc where proname in ('admin_sales_tax_summary','platform_revenue_kind_is_tax')))"
q -c "select t('29 rollback changed no ledger row', ledger_fingerprint() = '$FP')"
echo "== apply again (repeatable) =="; q -f $RC/migration.sql; q -f $RC/migration.sql; q -f $H/after.sql | grep -c PASS | sed "s/^/checks re-passed after re-apply: /"
q -c "select t('30 re-applied twice, ledger still identical', ledger_fingerprint() = '$FP')"
echo "== separate candidate: ledger write lockdown =="; q -v fp="$FP" -f $H/lockdown.sql
echo "ALL CHECKS PASSED"
