#!/usr/bin/env bash
# Late-refund-failure step on a throwaway local Postgres, with and without the reserve-hold step.
# Never touches a real database.
# As root: setpriv --reuid=1000 --regid=1000 --clear-groups env HOME=/tmp bash scripts/refund-reversal-first/run-stage2c.sh
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL || true
cd "$(dirname "$0")/../.."
RC=release-candidates/refund-reversal-first
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres >/dev/null 2>&1
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" start >/dev/null
q(){ psql -h "$D" -U postgres -d postgres -X -At -v ON_ERROR_STOP=1 -q "$@"; }
guard(){ q -c "select md5(pg_get_functiondef('public.refund_recovery_cases_guard()'::regprocedure))"; }
q -f scripts/refund-reversal-first/harness-schema.sql
if q -f $RC/stage2c_late_refund_failure.sql >/dev/null 2>"$D/pre.log"; then echo "FAIL: applied without the case table"; exit 1; else echo "PASS: refuses without the case table ($(grep -m1 -o 'preflight.*' "$D/pre.log"))"; fi
q -f $RC/migration.sql
q -f $RC/stage2_reserve_holds.sql
G0=$(guard)
q -c "INSERT INTO refund_recovery_cases (case_key, environment, order_id, seller_id, status, refund_cents, reversed_cents, stripe_refund_id) VALUES ('case-old-01','sandbox','00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-00000000000a','refunded',6000,5415,'re_old_1');
      INSERT INTO refund_recovery_cases (case_key, environment, order_id, seller_id, status, refund_cents, seller_debt_cents, needs_admin_review, review_reason) VALUES ('case-old-02','sandbox','00000000-0000-4000-8000-000000000022','00000000-0000-4000-8000-00000000000a','pending_seller_recovery',6000,5415,true,'seller share not taken back');"
q -f $RC/stage2c_late_refund_failure.sql
if q -f $RC/stage2c_late_refund_failure.sql >/dev/null 2>"$D/again.log"; then echo "FAIL: second apply allowed"; exit 1; else echo "PASS: second apply refused ($(grep -m1 -o 'preflight.*' "$D/again.log"))"; fi
q -c "INSERT INTO refund_recovery_cases (case_key, environment, order_id, seller_id, status, refund_cents, stripe_refund_id, refund_attempts, next_check_at) VALUES ('case-due-01','sandbox','00000000-0000-4000-8000-000000000023','00000000-0000-4000-8000-00000000000a','refunded',100,'re_due_1',1, now() - interval '1 minute')"
q -c "UPDATE refund_recovery_cases SET next_check_at = now() + interval '1 hour' WHERE case_key='case-old-01'" # keep check 1 meaningful: put it back below
q -c "UPDATE refund_recovery_cases SET next_check_at = now() - interval '1 second' WHERE case_key='case-old-01'"
q -f scripts/refund-reversal-first/scenarios-stage2c.sql 2>&1 | sed 's/^psql:[^ ]* NOTICE:  //' | grep -v '^$'
q -At -c "select case when (select count(*) from refund_recovery_holds where status='active')=1 then 'PASS' else 'FAIL' end || ': the seller reserve hold from the other step is untouched (1 active)'"
echo "== rollback =="
q -c "SET ROLE service_role; INSERT INTO refund_recovery_alerts (alert_key, case_key, environment, kind, detail) VALUES ('retry_sent:sandbox:re_old_2','case-old-01','sandbox','retry_sent','x')"
if q -f $RC/stage2c_late_refund_failure_rollback.sql >/dev/null 2>"$D/rb.log"; then echo "FAIL: rollback ran over an open alert"; exit 1; else echo "PASS: rollback refuses while an alert is unacknowledged ($(grep -m1 -o 'rollback refused.*' "$D/rb.log"))"; fi
q -c "UPDATE refund_recovery_alerts SET acknowledged_at=now(), acknowledged_by='00000000-0000-4000-8000-0000000000ad' WHERE acknowledged_at IS NULL"
q -c "UPDATE refund_recovery_cases SET status='refund_failed', needs_admin_review=true WHERE case_key='case-due-01'"
if q -f $RC/stage2c_late_refund_failure_rollback.sql >/dev/null 2>"$D/rb.log"; then echo "FAIL: rollback ran over a failed refund"; exit 1; else echo "PASS: rollback refuses while a buyer refund is in the failed state ($(grep -m1 -o 'rollback refused.*' "$D/rb.log"))"; fi
if q -f $RC/rollback.sql >/dev/null 2>"$D/rb2.log"; then echo "FAIL: case rollback ran first"; exit 1; else echo "PASS: case-table rollback refuses out of order ($(grep -m1 -o 'rollback order.*' "$D/rb2.log"))"; fi
q -c "UPDATE refund_recovery_cases SET status='refunded', stripe_refund_id='re_due_2', needs_admin_review=false WHERE case_key='case-due-01'"
N=$(q -c "select count(*) from refund_recovery_cases")
q -f $RC/stage2c_late_refund_failure_rollback.sql; echo "PASS: rollback runs once nothing is failed or unacknowledged"
[ "$(guard)" = "$G0" ] && echo "PASS: the case guard is back to exactly its earlier definition" || { echo "FAIL: guard differs after rollback"; exit 1; }
q -At -c "select case when to_regclass('public.refund_recovery_alerts') is null and not exists (select 1 from information_schema.columns where table_name='refund_recovery_cases' and column_name in ('refund_attempts','recheck_count','next_check_at','last_checked_at','manual_refund_required')) and (select count(*) from refund_recovery_cases)=$N and (select count(*) from refund_recovery_holds)=1 then 'PASS' else 'FAIL' end || ': alerts and added columns gone, all $N cases and the hold record kept'"
q -c "SET ROLE service_role; UPDATE refund_recovery_cases SET status='refund_failed' WHERE case_key='case-due-01'" >/dev/null 2>&1 && { echo "FAIL: failed status still accepted after rollback"; exit 1; } || echo "PASS: after rollback the failed status is refused again"
q -f $RC/stage2c_late_refund_failure.sql; echo "PASS: re-apply after rollback works"
q -At -c "select case when (select count(*) from refund_recovery_cases where refund_attempts=1)=2 then 'PASS' else 'FAIL' end || ': re-apply counts existing refunds as attempt 1 again'"
echo "ALL CHECKS PASSED"
