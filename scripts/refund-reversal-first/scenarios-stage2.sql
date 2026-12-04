\set QUIET on
CREATE FUNCTION pg_temp.ok(name text, cond boolean) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF cond THEN RAISE NOTICE 'PASS: %', name; ELSE RAISE EXCEPTION 'FAIL: %', name; END IF; END $$;
CREATE FUNCTION pg_temp.refused(name text, q text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN BEGIN EXECUTE q; EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'PASS: % (%)', name, left(SQLERRM, 60); RETURN; END; RAISE EXCEPTION 'FAIL: % was allowed', name; END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO PUBLIC;
\set SA '''00000000-0000-4000-8000-00000000000a'''
\set SB '''00000000-0000-4000-8000-00000000000b'''
SET ROLE service_role;
-- 1. a refund that completes straight away opens no hold
INSERT INTO refund_recovery_cases (case_key, environment, order_id, seller_id, status, refund_cents, reversed_cents, stripe_refund_id)
  VALUES ('case-clean-1','sandbox','00000000-0000-4000-8000-000000000011', :SA, 'refunded', 6000, 5415, 're_clean');
SELECT pg_temp.ok('1 a refund with nothing owed opens no hold', (SELECT count(*) = 0 FROM refund_recovery_holds));
-- 2. a failed take-back opens exactly one hold for the debt
INSERT INTO refund_recovery_cases (case_key, environment, order_id, seller_id, status, refund_cents, seller_debt_cents, needs_admin_review, review_reason)
  VALUES ('case-debt-1','sandbox','00000000-0000-4000-8000-000000000012', :SA, 'pending_seller_recovery', 6000, 5415, true, 'seller share not taken back');
SELECT pg_temp.ok('2 a failed take-back opens a hold for the exact debt', (SELECT status='active' AND owed_cents=5415 AND peak_owed_cents=5415 AND seller_id=:SA AND environment='sandbox' FROM refund_recovery_holds WHERE case_key='case-debt-1'));
-- 3. a retry that saves the same case again does not duplicate the hold
UPDATE refund_recovery_cases SET seller_debt_cents = 5415, review_reason = 'retry, still owed' WHERE case_key='case-debt-1';
SELECT pg_temp.ok('3 retrying the same case keeps one hold', (SELECT count(*) = 1 FROM refund_recovery_holds WHERE case_key='case-debt-1'));
-- 4. a partial recovery lowers what is owed and keeps the peak
UPDATE refund_recovery_cases SET seller_debt_cents = 2000, reversed_cents = 3415 WHERE case_key='case-debt-1';
SELECT pg_temp.ok('4 partial recovery lowers the owed amount, peak is kept', (SELECT status='active' AND owed_cents=2000 AND peak_owed_cents=5415 FROM refund_recovery_holds WHERE case_key='case-debt-1'));
-- 5. the server''s release check sees the owed amount, per seller and per environment
RESET ROLE;
SELECT pg_temp.ok('5 owed total for the seller in sandbox', public.refund_recovery_owed_cents(:SA, 'sandbox') = 2000);
SELECT pg_temp.ok('6 nothing owed in the live environment', public.refund_recovery_owed_cents(:SA, 'live') = 0);
SELECT pg_temp.ok('7 nothing owed by another seller', public.refund_recovery_owed_cents(:SB, 'sandbox') = 0);
SET ROLE service_role;
-- 8. a second case for the same seller adds a second hold; totals add up
INSERT INTO refund_recovery_cases (case_key, environment, order_id, seller_id, status, refund_cents, seller_debt_cents, needs_admin_review, review_reason)
  VALUES ('case-debt-2','sandbox','00000000-0000-4000-8000-000000000013', :SA, 'pending_seller_recovery', 1000, 900, true, 'seller share not taken back');
RESET ROLE;
SELECT pg_temp.ok('8 two open cases add up', public.refund_recovery_owed_cents(:SA, 'sandbox') = 2900);
SET ROLE service_role;
-- 9. recovery in full + confirmed buyer refund closes the hold, with a time stamp
UPDATE refund_recovery_cases SET status='refunded', stripe_refund_id='re_debt_1', seller_debt_cents=0, reversed_cents=5415, needs_admin_review=false WHERE case_key='case-debt-1';
SELECT pg_temp.ok('9 full recovery closes the hold', (SELECT status='recovered' AND owed_cents=0 AND recovered_at IS NOT NULL AND peak_owed_cents=5415 FROM refund_recovery_holds WHERE case_key='case-debt-1'));
-- 10. a take-back that leaves the seller''s Stripe balance below zero is also held, even though the buyer refund completed
INSERT INTO refund_recovery_cases (case_key, environment, order_id, seller_id, status, refund_cents, reversed_cents, seller_negative_balance_cents, keep_review, needs_admin_review, review_reason, stripe_refund_id)
  VALUES ('case-neg-1','sandbox','00000000-0000-4000-8000-000000000014', :SB, 'refunded', 6000, 5415, 1200, true, true, 'seller balance below zero', 're_neg_1');
SELECT pg_temp.ok('10 a negative seller balance after take-back is held', (SELECT status='active' AND owed_cents=1200 FROM refund_recovery_holds WHERE case_key='case-neg-1'));
UPDATE refund_recovery_cases SET seller_negative_balance_cents = 0 WHERE case_key='case-neg-1';
SELECT pg_temp.ok('11 it closes once the balance is back to zero', (SELECT status='recovered' FROM refund_recovery_holds WHERE case_key='case-neg-1'));
-- 12. a hold that re-opens (debt found again) becomes active again, same record
UPDATE refund_recovery_cases SET seller_negative_balance_cents = 300 WHERE case_key='case-neg-1';
SELECT pg_temp.ok('12 a re-opened debt re-activates the same hold', (SELECT status='active' AND owed_cents=300 AND peak_owed_cents=1200 AND recovered_at IS NULL FROM refund_recovery_holds WHERE case_key='case-neg-1') AND (SELECT count(*)=1 FROM refund_recovery_holds WHERE case_key='case-neg-1'));
-- 13-16. nobody edits or removes a hold directly, not even the server credential
SELECT pg_temp.refused('13 the server cannot write a hold directly', $$INSERT INTO refund_recovery_holds (case_key, environment, order_id, seller_id, status, owed_cents, peak_owed_cents) VALUES ('case-clean-1','sandbox','00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-00000000000a','active',1,1)$$);
SELECT pg_temp.refused('14 the server cannot forgive a hold directly', $$UPDATE refund_recovery_holds SET owed_cents = 0, status='recovered', recovered_at=now() WHERE case_key='case-debt-2'$$);
SELECT pg_temp.refused('15 the server cannot delete a hold', $$DELETE FROM refund_recovery_holds WHERE case_key='case-debt-2'$$);
SELECT pg_temp.refused('16 a case with a hold cannot be deleted', $$DELETE FROM refund_recovery_cases WHERE case_key='case-debt-2'$$);
RESET ROLE;
SELECT pg_temp.refused('17 even the database owner cannot delete a hold record', $$DELETE FROM refund_recovery_holds WHERE case_key='case-debt-2'$$);
SELECT pg_temp.refused('18 a hold cannot be moved to another seller', $$UPDATE refund_recovery_holds SET seller_id='00000000-0000-4000-8000-00000000000b' WHERE case_key='case-debt-2'$$);
-- 19-24. who can read
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-00000000000a';
SELECT pg_temp.ok('19 a seller reads their own holds only', (SELECT count(*) = 2 AND bool_and(seller_id = '00000000-0000-4000-8000-00000000000a') FROM refund_recovery_holds));
SELECT pg_temp.refused('20 a seller cannot clear their own hold', $$UPDATE refund_recovery_holds SET owed_cents=0$$);
SELECT pg_temp.refused('21 a seller cannot call the owed-total routine', $$SELECT public.refund_recovery_owed_cents('00000000-0000-4000-8000-00000000000a','sandbox')$$);
SET test.uid = '00000000-0000-4000-8000-00000000000c';
SELECT pg_temp.ok('22 an unrelated member sees no holds', (SELECT count(*) = 0 FROM refund_recovery_holds));
SET test.uid = '00000000-0000-4000-8000-0000000000ad';
SELECT pg_temp.ok('23 an admin sees every hold', (SELECT count(*) = 3 FROM refund_recovery_holds));
SELECT pg_temp.refused('24 an admin cannot edit a hold from the browser', $$UPDATE refund_recovery_holds SET owed_cents=0$$);
RESET ROLE; SET ROLE anon;
SELECT pg_temp.refused('25 signed-out visitors cannot read holds', $$SELECT * FROM refund_recovery_holds$$);
RESET ROLE;
