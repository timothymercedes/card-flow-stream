\set QUIET on
CREATE FUNCTION pg_temp.ok(name text, cond boolean) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF cond THEN RAISE NOTICE 'PASS: %', name; ELSE RAISE EXCEPTION 'FAIL: %', name; END IF; END $$;
CREATE FUNCTION pg_temp.refused(name text, q text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN BEGIN EXECUTE q; EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'PASS: % (%)', name, left(SQLERRM, 60); RETURN; END; RAISE EXCEPTION 'FAIL: % was allowed', name; END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO PUBLIC;
\set O '''00000000-0000-4000-8000-000000000001'''
\set S '''00000000-0000-4000-8000-00000000000a'''
SET ROLE service_role;
INSERT INTO refund_recovery_cases (case_key, environment, order_id, seller_id, status, refund_cents, seller_debt_cents, needs_admin_review, review_reason)
  VALUES ('case-wait-1', 'sandbox', :O, :S, 'pending_seller_recovery', 6000, 5415, true, 'seller share not taken back');
SELECT pg_temp.ok('server records a waiting refund with its debt', (SELECT seller_debt_cents = 5415 AND needs_admin_review FROM refund_recovery_cases WHERE case_key = 'case-wait-1'));
SELECT pg_temp.refused('a waiting refund cannot be unflagged', $$INSERT INTO refund_recovery_cases (case_key, environment, order_id, seller_id, status, refund_cents) VALUES ('case-wait-2','sandbox','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-00000000000a','pending_seller_recovery',100)$$);
SELECT pg_temp.refused('"refunded" needs Stripe''s refund on record', $$UPDATE refund_recovery_cases SET status='refunded', seller_debt_cents=0 WHERE case_key='case-wait-1'$$);
SELECT pg_temp.refused('"refunded" is refused while a debt is still owed', $$UPDATE refund_recovery_cases SET status='refunded', stripe_refund_id='re_1' WHERE case_key='case-wait-1'$$);
SELECT pg_temp.refused('a case cannot move to another order', $$UPDATE refund_recovery_cases SET order_id='00000000-0000-4000-8000-000000000009' WHERE case_key='case-wait-1'$$);
SELECT pg_temp.refused('a case cannot move to another seller', $$UPDATE refund_recovery_cases SET seller_id='00000000-0000-4000-8000-00000000000b' WHERE case_key='case-wait-1'$$);
SELECT pg_temp.refused('the same case cannot be recorded twice', $$INSERT INTO refund_recovery_cases (case_key, environment, order_id, seller_id, status, refund_cents) VALUES ('case-wait-1','sandbox','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-00000000000a','refund_pending',6000)$$);
UPDATE refund_recovery_cases SET status='refunded', stripe_refund_id='re_1', seller_debt_cents=0, reversed_cents=5415, needs_admin_review=false WHERE case_key='case-wait-1';
SELECT pg_temp.ok('recovered case completes once the refund is confirmed', (SELECT status = 'refunded' FROM refund_recovery_cases WHERE case_key='case-wait-1'));
SELECT pg_temp.refused('a completed refund cannot be reopened', $$UPDATE refund_recovery_cases SET status='refund_pending' WHERE case_key='case-wait-1'$$);
SELECT pg_temp.refused('a completed refund amount cannot change', $$UPDATE refund_recovery_cases SET refund_cents=1 WHERE case_key='case-wait-1'$$);
SELECT pg_temp.refused('reversed amount cannot go down', $$UPDATE refund_recovery_cases SET reversed_cents=0 WHERE case_key='case-wait-1'$$);
SELECT pg_temp.refused('one Stripe refund cannot close two cases', $$INSERT INTO refund_recovery_cases (case_key, environment, order_id, seller_id, status, refund_cents, stripe_refund_id) VALUES ('case-dupe-1','sandbox','00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-00000000000a','refunded',10,'re_1')$$);
RESET ROLE;
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-00000000000a';
SELECT pg_temp.ok('the seller cannot read cases', (SELECT count(*) = 0 FROM refund_recovery_cases));
SELECT pg_temp.refused('a signed-in member cannot write a case', $$INSERT INTO refund_recovery_cases (case_key, environment, order_id, seller_id, status, refund_cents) VALUES ('case-hack-1','sandbox','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-00000000000a','refund_pending',1)$$);
SELECT pg_temp.refused('a signed-in member cannot edit a case', $$UPDATE refund_recovery_cases SET seller_debt_cents=0$$);
SET test.uid = '00000000-0000-4000-8000-0000000000ad';
SELECT pg_temp.ok('an admin can read cases', (SELECT count(*) = 1 FROM refund_recovery_cases));
SELECT pg_temp.refused('an admin cannot edit a case from the browser', $$UPDATE refund_recovery_cases SET review_reason='x'$$);
RESET ROLE; SET ROLE anon;
SELECT pg_temp.refused('signed-out visitors cannot read cases', $$SELECT * FROM refund_recovery_cases$$);
RESET ROLE;
