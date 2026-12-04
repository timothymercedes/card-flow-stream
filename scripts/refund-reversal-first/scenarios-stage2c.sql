\set QUIET on
CREATE FUNCTION pg_temp.ok(name text, cond boolean) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF cond THEN RAISE NOTICE 'PASS: %', name; ELSE RAISE EXCEPTION 'FAIL: %', name; END IF; END $$;
CREATE FUNCTION pg_temp.refused(name text, q text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN BEGIN EXECUTE q; EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'PASS: % (%)', name, left(SQLERRM, 60); RETURN; END; RAISE EXCEPTION 'FAIL: % was allowed', name; END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO PUBLIC;
\set SA '''00000000-0000-4000-8000-00000000000a'''
SELECT pg_temp.ok('1 a refund recorded before this step counts as attempt 1 and is due for a re-read', (SELECT refund_attempts = 1 AND next_check_at <= now() FROM refund_recovery_cases WHERE case_key='case-old-01'));
SELECT pg_temp.ok('2 a case without a buyer refund is not scheduled', (SELECT refund_attempts = 0 AND next_check_at IS NULL FROM refund_recovery_cases WHERE case_key='case-old-02'));
SET ROLE service_role;
-- late failure of a completed refund
SELECT pg_temp.refused('3 a completed refund still cannot be reopened as pending', $$UPDATE refund_recovery_cases SET status='refund_pending' WHERE case_key='case-old-01'$$);
SELECT pg_temp.refused('4 a completed refund cannot be marked failed without a staff flag', $$UPDATE refund_recovery_cases SET status='refund_failed' WHERE case_key='case-old-01'$$);
SELECT pg_temp.refused('5 a completed refund cannot be marked failed under a different refund', $$UPDATE refund_recovery_cases SET status='refund_failed', needs_admin_review=true, stripe_refund_id='re_other' WHERE case_key='case-old-01'$$);
SELECT pg_temp.refused('6 a completed refund cannot change its amount on the way to failed', $$UPDATE refund_recovery_cases SET status='refund_failed', needs_admin_review=true, refund_cents=1 WHERE case_key='case-old-01'$$);
UPDATE refund_recovery_cases SET status='refund_failed', needs_admin_review=true, review_reason='Stripe failed the buyer refund after accepting it', next_check_at=NULL, manual_refund_required=true WHERE case_key='case-old-01';
SELECT pg_temp.ok('7 the same refund can be recorded as failed later, flagged for staff', (SELECT status='refund_failed' AND needs_admin_review AND stripe_refund_id='re_old_1' AND reversed_cents=5415 FROM refund_recovery_cases WHERE case_key='case-old-01'));
SELECT pg_temp.refused('8 the failed refund cannot be counted as refunded again', $$UPDATE refund_recovery_cases SET status='refunded' WHERE case_key='case-old-01'$$);
SELECT pg_temp.refused('9 the failed refund cannot be put back to pending under the same refund', $$UPDATE refund_recovery_cases SET status='refund_pending' WHERE case_key='case-old-01'$$);
SELECT pg_temp.refused('10 a failed buyer refund cannot go back to waiting on the seller', $$UPDATE refund_recovery_cases SET status='pending_seller_recovery', stripe_refund_id=NULL WHERE case_key='case-old-01'$$);
SELECT pg_temp.refused('11 a failed case cannot lose its staff flag', $$UPDATE refund_recovery_cases SET needs_admin_review=false WHERE case_key='case-old-01'$$);
SELECT pg_temp.refused('12 the seller share already taken back cannot go down', $$UPDATE refund_recovery_cases SET reversed_cents=0 WHERE case_key='case-old-01'$$);
SELECT pg_temp.refused('13 a failed refund keeps its amount', $$UPDATE refund_recovery_cases SET refund_cents=100 WHERE case_key='case-old-01'$$);
-- staff alerts
INSERT INTO refund_recovery_alerts (alert_key, case_key, environment, kind, detail) VALUES ('refund_failed_later:sandbox:re_old_1','case-old-01','sandbox','refund_failed_later','Stripe failed refund re_old_1');
SELECT pg_temp.refused('14 the same alert cannot be raised twice', $$INSERT INTO refund_recovery_alerts (alert_key, case_key, environment, kind, detail) VALUES ('refund_failed_later:sandbox:re_old_1','case-old-01','sandbox','refund_failed_later','again')$$);
SELECT pg_temp.refused('15 an alert needs a real case', $$INSERT INTO refund_recovery_alerts (alert_key, case_key, environment, kind, detail) VALUES ('refund_failed_later:sandbox:re_x','case-none-1','sandbox','refund_failed_later','x')$$);
SELECT pg_temp.refused('16 an alert kind outside the list is refused', $$INSERT INTO refund_recovery_alerts (alert_key, case_key, environment, kind, detail) VALUES ('forgiven:sandbox:re_old_1','case-old-01','sandbox','forgiven','x')$$);
SELECT pg_temp.refused('17 an alert cannot be rewritten', $$UPDATE refund_recovery_alerts SET detail='nothing happened' WHERE case_key='case-old-01'$$);
SELECT pg_temp.refused('18 an alert cannot be deleted, even by the server', $$DELETE FROM refund_recovery_alerts WHERE case_key='case-old-01'$$);
-- re-send
UPDATE refund_recovery_cases SET status='refund_pending', stripe_refund_id='re_old_2', refund_attempts=2, manual_refund_required=false, next_check_at=now() + interval '1 hour' WHERE case_key='case-old-01';
SELECT pg_temp.ok('19 a re-sent refund is recorded as attempt 2 under a new refund', (SELECT status='refund_pending' AND refund_attempts=2 AND stripe_refund_id='re_old_2' FROM refund_recovery_cases WHERE case_key='case-old-01'));
SELECT pg_temp.refused('20 attempts cannot go down', $$UPDATE refund_recovery_cases SET refund_attempts=1 WHERE case_key='case-old-01'$$);
SELECT pg_temp.refused('21 a fourth attempt is refused', $$UPDATE refund_recovery_cases SET refund_attempts=4 WHERE case_key='case-old-01'$$);
SELECT pg_temp.refused('22 the same Stripe refund cannot belong to two cases', $$UPDATE refund_recovery_cases SET stripe_refund_id='re_old_2' WHERE case_key='case-old-02'$$);
UPDATE refund_recovery_cases SET status='refunded', needs_admin_review=false, review_reason=NULL, recheck_count=0 WHERE case_key='case-old-01';
SELECT pg_temp.ok('23 the re-sent refund completes the case', (SELECT status='refunded' AND stripe_refund_id='re_old_2' AND seller_debt_cents=0 FROM refund_recovery_cases WHERE case_key='case-old-01'));
SELECT pg_temp.ok('24 due cases are found by their next re-read time', (SELECT array_agg(case_key ORDER BY case_key) = ARRAY['case-due-01'] FROM refund_recovery_cases WHERE next_check_at <= now()));
RESET ROLE;
-- who can see and write
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-0000000000aa';
SELECT pg_temp.ok('25 a member sees no refund alerts', (SELECT count(*) = 0 FROM refund_recovery_alerts));
SELECT pg_temp.refused('26 a member cannot raise an alert', $$INSERT INTO refund_recovery_alerts (alert_key, case_key, environment, kind, detail) VALUES ('recovered:sandbox:zz','case-old-01','sandbox','recovered','x')$$);
SELECT pg_temp.refused('27 a member cannot acknowledge an alert', $$UPDATE refund_recovery_alerts SET acknowledged_at=now(), acknowledged_by='00000000-0000-4000-8000-0000000000aa' WHERE true RETURNING 1/ (SELECT count(*) FROM refund_recovery_alerts)$$);
SET test.uid = '00000000-0000-4000-8000-0000000000ad';
SELECT pg_temp.ok('28 staff see the alert', (SELECT count(*) = 1 FROM refund_recovery_alerts));
SELECT pg_temp.refused('29 staff cannot write alerts from a browser', $$DELETE FROM refund_recovery_alerts$$);
RESET ROLE; SET ROLE anon;
SELECT pg_temp.refused('30 a visitor cannot read refund alerts', $$SELECT count(*) FROM refund_recovery_alerts$$);
RESET ROLE; SET ROLE service_role;
SELECT pg_temp.refused('31 an alert cannot be acknowledged without a name', $$UPDATE refund_recovery_alerts SET acknowledged_at=now() WHERE case_key='case-old-01'$$);
UPDATE refund_recovery_alerts SET acknowledged_at=now(), acknowledged_by='00000000-0000-4000-8000-0000000000ad' WHERE case_key='case-old-01';
SELECT pg_temp.refused('32 an alert is acknowledged once', $$UPDATE refund_recovery_alerts SET acknowledged_by='00000000-0000-4000-8000-0000000000aa' WHERE case_key='case-old-01'$$);
RESET ROLE;
