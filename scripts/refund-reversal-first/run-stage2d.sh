#!/usr/bin/env bash
# Manual-repayment step on a throwaway local Postgres. Never touches a real database.
# As root: setpriv --reuid=1000 --regid=1000 --clear-groups env HOME=/tmp bash scripts/refund-reversal-first/run-stage2d.sh
set -uo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL || true
cd "$(dirname "$0")/../.."
RC=release-candidates/refund-reversal-first
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres >/dev/null 2>&1
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" start >/dev/null
q(){ psql -h "$D" -U postgres -d postgres -X -At -v ON_ERROR_STOP=1 -q "$@"; }
F=0
ok(){ echo "PASS: $1"; }
bad(){ echo "FAIL: $1"; F=$((F+1)); }
# yes "label" sql  -> must succeed;  no "label" "expected text" sql -> must be refused with that text
yes(){ if q -c "$2" >/dev/null 2>"$D/e"; then ok "$1"; else bad "$1 ($(head -1 "$D/e"))"; fi; }
no(){ if q -c "$3" >/dev/null 2>"$D/e"; then bad "$1 (was accepted)"; elif grep -q "$2" "$D/e"; then ok "$1"; else bad "$1 (wrong reason: $(head -1 "$D/e"))"; fi; }
is(){ [ "$(q -c "$2")" = "$3" ] && ok "$1" || bad "$1 (got $(q -c "$2"))"; }
A=00000000-0000-4000-8000-0000000000ad; B=00000000-0000-4000-8000-0000000000b2
S=00000000-0000-4000-8000-00000000000a
q -f scripts/refund-reversal-first/harness-schema.sql
q -f $RC/migration.sql; q -f $RC/stage2_reserve_holds.sql
if q -f $RC/stage2d_manual_repayment.sql >/dev/null 2>"$D/e"; then bad "applied without the late-failure step"; else ok "refuses without the late-failure step ($(grep -m1 -o 'preflight.*' "$D/e"))"; fi
q -f $RC/stage2c_late_refund_failure.sql
G0=$(q -c "select md5(pg_get_functiondef('public.refund_recovery_cases_guard()'::regprocedure))")
q -f $RC/stage2d_manual_repayment.sql && ok "applies on top of the late-failure step"
if q -f $RC/stage2d_manual_repayment.sql >/dev/null 2>"$D/e"; then bad "second apply allowed"; else ok "second apply refused"; fi
is "the late-failure case guard itself is unchanged" "select md5(pg_get_functiondef('public.refund_recovery_cases_guard()'::regprocedure))" "$G0"
mk(){ q -c "INSERT INTO refund_recovery_cases (case_key, environment, order_id, seller_id, status, refund_cents, reversed_cents, stripe_refund_id, refund_attempts, needs_admin_review, review_reason, manual_refund_required) VALUES ('$1','sandbox','$2','$S','$3',5000,1425,'re_$1',1,true,'failed',$4)"; }
mk case-man-0001 00000000-0000-4000-8000-000000000031 refund_failed true
mk case-man-0002 00000000-0000-4000-8000-000000000032 refund_failed false
mk case-man-0003 00000000-0000-4000-8000-000000000033 refund_failed true
q -c "INSERT INTO refund_recovery_cases (case_key, environment, order_id, seller_id, status, refund_cents, reversed_cents, stripe_refund_id, refund_attempts) VALUES ('case-man-0004','sandbox','00000000-0000-4000-8000-000000000034','$S','refunded',5000,1425,'re_ok',1)"
ins(){ echo "SET ROLE service_role; INSERT INTO refund_manual_repayments (case_key, environment, order_id, amount_cents, method, reference, sent_on, recorded_by) VALUES ('$1','${6:-sandbox}','$2',$3,'${4:-bank_transfer}','${5:-WIRE-7731}', current_date, '$A')"; }
O1=00000000-0000-4000-8000-000000000031; O2=00000000-0000-4000-8000-000000000032; O3=00000000-0000-4000-8000-000000000033; O4=00000000-0000-4000-8000-000000000034
no "refused for a case not marked 'pay another way'" "not waiting" "$(ins case-man-0002 $O2 5000)"
no "refused for a case whose card refund succeeded" "not waiting" "$(ins case-man-0004 $O4 5000)"
no "refused for an unknown case" "" "$(ins case-none-0001 $O1 5000)"
no "refused for less than the amount owed" "must equal" "$(ins case-man-0001 $O1 4999)"
no "refused for more than the amount owed" "must equal" "$(ins case-man-0001 $O1 5001)"
no "refused for another order" "does not match" "$(ins case-man-0001 $O2 5000)"
no "refused for the other environment" "does not match" "$(ins case-man-0001 $O1 5000 bank_transfer WIRE-7731 live)"
no "refused for an unknown way of paying" "method" "$(ins case-man-0001 $O1 5000 cash)"
no "refused when the reference holds a card number" "reference" "$(ins case-man-0001 $O1 5000 bank_transfer '4242 4242 4242 4242')"
no "refused when recorded and confirmed in one step" "second step" "SET ROLE service_role; INSERT INTO refund_manual_repayments (case_key, environment, order_id, amount_cents, method, reference, sent_on, recorded_by, confirmed_by, confirmed_at) VALUES ('case-man-0001','sandbox','$O1',5000,'check','CHK-1001', current_date, '$A', '$B', now())"
no "refused with a payment date in the future" "not_sent_in_future" "SET ROLE service_role; INSERT INTO refund_manual_repayments (case_key, environment, order_id, amount_cents, method, reference, sent_on, recorded_by) VALUES ('case-man-0001','sandbox','$O1',5000,'check','CHK-1001', current_date + 5, '$A')"
yes "one repayment for exactly the amount owed is recorded" "$(ins case-man-0001 $O1 5000)"
no "a second repayment for the same case is refused" "duplicate key" "$(ins case-man-0001 $O1 5000 check CHK-2002)"
is "exactly one repayment on record" "select count(*) from refund_manual_repayments" 1
# two at the same moment
( q -c "$(ins case-man-0003 $O3 5000 check CHK-3003)" >/dev/null 2>&1 & q -c "$(ins case-man-0003 $O3 5000 payment_app APP-3004)" >/dev/null 2>&1 & wait )
is "two entries at the same moment leave one repayment" "select count(*) from refund_manual_repayments where case_key='case-man-0003'" 1
no "anon cannot read repayments" "permission denied" "SET ROLE anon; SELECT count(*) FROM refund_manual_repayments"
is "a signed-in member sees none" "SET test.uid='00000000-0000-4000-8000-0000000000c3'; SET ROLE authenticated; SELECT count(*) FROM refund_manual_repayments" 0
is "staff see them" "SET test.uid='$A'; SET ROLE authenticated; SELECT count(*) FROM refund_manual_repayments" 2
no "a signed-in member cannot record one" "permission denied" "SET ROLE authenticated; INSERT INTO refund_manual_repayments (case_key, environment, order_id, amount_cents, method, reference, sent_on, recorded_by) VALUES ('case-man-0002','sandbox','$O2',5000,'check','CHK-1', current_date, '$A')"
no "the same staff member cannot confirm their own entry" "confirmed_by_another" "SET ROLE service_role; UPDATE refund_manual_repayments SET confirmed_by='$A', confirmed_at=now() WHERE case_key='case-man-0001'"
yes "a different staff member confirms it" "SET ROLE service_role; UPDATE refund_manual_repayments SET confirmed_by='$B', confirmed_at=now() WHERE case_key='case-man-0001'"
no "a confirmation cannot be changed" "confirmed once" "SET ROLE service_role; UPDATE refund_manual_repayments SET confirmed_by='00000000-0000-4000-8000-0000000000c3' WHERE case_key='case-man-0001'"
no "the amount cannot be rewritten" "cannot be rewritten" "SET ROLE service_role; UPDATE refund_manual_repayments SET amount_cents=1 WHERE case_key='case-man-0001'"
no "the reference cannot be rewritten" "cannot be rewritten" "SET ROLE service_role; UPDATE refund_manual_repayments SET reference='OTHER-1' WHERE case_key='case-man-0001'"
no "a repayment cannot be deleted, even by the server" "permission denied\|permanent" "SET ROLE service_role; DELETE FROM refund_manual_repayments WHERE case_key='case-man-0001'"
no "a repayment cannot be deleted by the database owner either" "permanent" "DELETE FROM refund_manual_repayments WHERE case_key='case-man-0001'"
# the repaid case can no longer be re-sent
no "a re-send claim (case leaves 'pay another way') is refused after repayment" "repaid another way" "SET ROLE service_role; UPDATE refund_recovery_cases SET manual_refund_required=false WHERE case_key='case-man-0001'"
no "a new card refund cannot be counted for a repaid case" "repaid another way" "SET ROLE service_role; UPDATE refund_recovery_cases SET status='refunded', stripe_refund_id='re_new', needs_admin_review=false WHERE case_key='case-man-0001'"
no "the attempt counter cannot rise for a repaid case" "repaid another way" "SET ROLE service_role; UPDATE refund_recovery_cases SET refund_attempts=2 WHERE case_key='case-man-0001'"
yes "a repaid case can still be re-read (check time and history saved)" "SET ROLE service_role; UPDATE refund_recovery_cases SET last_checked_at=now(), events='[{\"type\":\"x\"}]'::jsonb WHERE case_key='case-man-0001'"
# the claim wins first: repayment then refused
yes "a staff re-send claims a case first" "SET ROLE service_role; UPDATE refund_recovery_cases SET manual_refund_required=false WHERE case_key='case-man-0002'"
no "and a repayment for that case is then refused" "not waiting" "$(ins case-man-0002 $O2 5000)"
is "seller share recovered is untouched" "select sum(reversed_cents) from refund_recovery_cases where case_key like 'case-man-%'" 5700
is "no hold record was created or changed by repayments" "select count(*) from refund_recovery_holds" 0
echo "== rollback =="
if q -f $RC/stage2c_late_refund_failure_rollback.sql >/dev/null 2>"$D/e"; then bad "late-failure rollback ran first"; else ok "late-failure rollback refuses out of order ($(grep -m1 -o 'rollback order.*' "$D/e"))"; fi
if q -f $RC/stage2d_manual_repayment_rollback.sql >/dev/null 2>"$D/e"; then bad "rollback ran over recorded repayments"; else ok "rollback refuses while repayments are on record ($(grep -m1 -o 'rollback refused.*' "$D/e"))"; fi
is "repayments still there after the refused rollback" "select count(*) from refund_manual_repayments" 2
# empty copy: rollback and re-apply
q -c "CREATE DATABASE empty2" ; qe(){ psql -h "$D" -U postgres -d empty2 -X -At -v ON_ERROR_STOP=1 -q "$@"; }
sed '/^CREATE ROLE/d' scripts/refund-reversal-first/harness-schema.sql | qe -f - # roles are shared by the whole throwaway server
if qe -f $RC/migration.sql >/dev/null 2>"$D/e" && qe -f $RC/stage2_reserve_holds.sql >/dev/null 2>>"$D/e" && qe -f $RC/stage2c_late_refund_failure.sql >/dev/null 2>>"$D/e" && qe -f $RC/stage2d_manual_repayment.sql >/dev/null 2>>"$D/e"; then
  qe -f $RC/stage2d_manual_repayment_rollback.sql >/dev/null 2>"$D/e" && ok "rollback runs when no repayment exists" || bad "rollback on empty ($(head -1 "$D/e"))"
  [ "$(qe -c "select to_regclass('public.refund_manual_repayments') is null and not exists (select 1 from pg_trigger where tgname='refund_recovery_cases_repaid_guard') and to_regprocedure('public.refund_manual_repayments_guard()') is null")" = t ] && ok "table, guard and case trigger are gone; nothing else removed" || bad "rollback left something"
  qe -f $RC/stage2d_manual_repayment.sql >/dev/null 2>"$D/e" && ok "re-apply after rollback works" || bad "re-apply"
  qe -f $RC/stage2d_manual_repayment_rollback.sql >/dev/null && qe -f $RC/stage2c_late_refund_failure_rollback.sql >/dev/null 2>"$D/e" && ok "then the late-failure rollback runs in order" || bad "2c rollback after 2d ($(head -1 "$D/e"))"
else bad "second database setup ($(head -2 "$D/e"))"; fi
[ $F = 0 ] && echo "ALL CHECKS PASSED" || echo "FAILURES: $F"
exit $F
