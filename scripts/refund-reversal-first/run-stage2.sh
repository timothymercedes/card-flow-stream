#!/usr/bin/env bash
# Stage 2 reserve-hold addendum on a throwaway local Postgres. Never touches a real database.
# As root: setpriv --reuid=1000 --regid=1000 --clear-groups env HOME=/tmp bash scripts/refund-reversal-first/run-stage2.sh
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL || true
cd "$(dirname "$0")/../.."
RC=release-candidates/refund-reversal-first
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres >/dev/null 2>&1
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" start >/dev/null
q(){ psql -h "$D" -U postgres -d postgres -X -At -v ON_ERROR_STOP=1 -q "$@"; }
q -f scripts/refund-reversal-first/harness-schema.sql
if q -f $RC/stage2_reserve_holds.sql >/dev/null 2>"$D/pre.log"; then echo "FAIL: stage 2 applied without the case table"; exit 1; else echo "PASS: stage 2 refuses without the case table ($(grep -m1 -o 'preflight.*' "$D/pre.log"))"; fi
q -f $RC/migration.sql
q -f $RC/stage2_reserve_holds.sql
if q -f $RC/stage2_reserve_holds.sql >/dev/null 2>"$D/again.log"; then echo "FAIL: second apply allowed"; exit 1; else echo "PASS: second apply refused ($(grep -m1 -o 'preflight.*' "$D/again.log"))"; fi
q -f scripts/refund-reversal-first/scenarios-stage2.sql 2>&1 | sed 's/^psql:[^ ]* NOTICE:  //' | grep -v '^$'
echo "== rollback =="
if q -f $RC/stage2_reserve_holds_rollback.sql >/dev/null 2>"$D/rb.log"; then echo "FAIL: rollback ran over active holds"; exit 1; else echo "PASS: rollback refuses while holds are active ($(grep -m1 -o 'rollback refused.*' "$D/rb.log"))"; fi
if q -f $RC/rollback.sql >/dev/null 2>"$D/rb2.log"; then echo "FAIL: case rollback ran before the hold rollback"; exit 1; else echo "PASS: case-table rollback refuses out of order ($(grep -m1 -o 'rollback order.*' "$D/rb2.log"))"; fi
q -c "SET session_replication_role=replica; UPDATE refund_recovery_holds SET status='recovered', owed_cents=0, recovered_at=now() WHERE status='active'; UPDATE refund_recovery_cases SET status='refunded', seller_debt_cents=0, stripe_refund_id=coalesce(stripe_refund_id,'re_'||case_key) WHERE status<>'refunded'"
q -f $RC/stage2_reserve_holds_rollback.sql; echo "PASS: hold rollback runs once nothing is owed"
q -f $RC/stage2_reserve_holds_rollback.sql; echo "PASS: hold rollback is repeatable"
q -At -c "select case when to_regclass('public.refund_recovery_holds') is null and to_regprocedure('public.refund_recovery_sync_hold()') is null and to_regclass('public.refund_recovery_cases') is not null and (select count(*) from refund_recovery_cases)=4 then 'PASS' else 'FAIL' end || ': hold objects gone, all 4 refund cases untouched'"
q -f $RC/rollback.sql; echo "PASS: case-table rollback runs after the hold rollback"
q -f $RC/rollback.sql; echo "PASS: case-table rollback is repeatable"
q -f $RC/stage2_reserve_holds.sql >/dev/null 2>&1 && { echo "FAIL: stage 2 applied after full rollback"; exit 1; } || echo "PASS: after full rollback the starting state is restored"
