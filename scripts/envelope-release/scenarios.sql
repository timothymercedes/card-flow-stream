\set ON_ERROR_STOP 1
CREATE FUNCTION pg_temp.check(_name text, _ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT COALESCE(_ok,false) THEN RAISE EXCEPTION 'FAIL: %', _name; END IF; RAISE NOTICE 'PASS: %', _name; END $$;
CREATE FUNCTION pg_temp.fails(_sql text, _like text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN EXECUTE _sql; RETURN false; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM LIKE _like; END $$;
CREATE FUNCTION pg_temp.avail(_s uuid) RETURNS bigint LANGUAGE sql AS $$ SELECT COALESCE((SELECT available_cents FROM v_seller_available_balance WHERE seller_id=_s),0) $$;
\set S '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-0000000000b1'''
\set B2 '''00000000-0000-0000-0000-0000000000b2'''
INSERT INTO profiles(id) VALUES (:B),(:B2);
-- Envelope orders: $10 card + $0.80 shipping, seller earns $9.50, no tracking, no label.
INSERT INTO orders(id,seller_id,buyer_id,amount,shipping_amount,seller_payout_amount,tracking_number,shipping_status,created_at) VALUES
 ('00000000-0000-0000-0000-0000000000e1',:S,:B,10.80,0.80,9.50,NULL,'pending_shipment',now()-interval '40 days'),
 ('00000000-0000-0000-0000-0000000000e2',:S,:B2,10.80,0.80,9.50,NULL,'pending_shipment',now()-interval '30 days'),
 ('00000000-0000-0000-0000-0000000000e3',:S,:B,25.80,0.80,22.00,NULL,'pending_shipment',now()-interval '20 days'),
 ('00000000-0000-0000-0000-0000000000e4',:S,:B,10.80,0.80,9.50,'9400100000000000000001','label_created',now()-interval '10 days'),
 ('00000000-0000-0000-0000-0000000000e5',:S,:B2,10.80,0.80,9.50,NULL,'pending_shipment',now()-interval '50 days'),
 ('00000000-0000-0000-0000-0000000000e6',:S,:B,10.80,0.80,9.50,NULL,'pending_shipment',now()-interval '60 days');
UPDATE orders SET payment_status='pending' WHERE id='00000000-0000-0000-0000-0000000000e6';

SELECT pg_temp.check('nothing available before mailing', pg_temp.avail(:S) = 0);
SELECT pg_temp.check('another seller cannot mark it mailed', pg_temp.fails($q$SELECT mark_envelope_mailed('00000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-0000000000b1')$q$, '%order not found%'));
SELECT pg_temp.check('$20+ orders need tracking', pg_temp.fails($q$SELECT mark_envelope_mailed('00000000-0000-0000-0000-0000000000e3','00000000-0000-0000-0000-00000000000a')$q$, '%need tracked shipping%'));
SELECT pg_temp.check('tracked orders cannot use the envelope path', pg_temp.fails($q$SELECT mark_envelope_mailed('00000000-0000-0000-0000-0000000000e4','00000000-0000-0000-0000-00000000000a')$q$, '%already has tracked shipping%'));
SELECT pg_temp.check('unpaid orders cannot be mailed for payout', pg_temp.fails($q$SELECT mark_envelope_mailed('00000000-0000-0000-0000-0000000000e6','00000000-0000-0000-0000-00000000000a')$q$, '%not paid%'));

SELECT mark_envelope_mailed('00000000-0000-0000-0000-0000000000e1',:S);
SELECT pg_temp.check('mailing schedules release exactly 14 days later',
  (SELECT payout_eligible_at = envelope_mailed_at + interval '14 days' AND status='shipped' AND carrier='USPS (untracked)' FROM orders WHERE id='00000000-0000-0000-0000-0000000000e1'));
SELECT pg_temp.check('mailing alone releases nothing', pg_temp.avail(:S) = 0);
SELECT pg_temp.check('buyer is told to confirm receipt', (SELECT count(*) FROM notifications WHERE user_id=:B AND body LIKE '%mailed without tracking%') = 1);
SELECT pg_temp.check('marking mailed twice changes nothing', (mark_envelope_mailed('00000000-0000-0000-0000-0000000000e1',:S)->>'already')::boolean
  AND (SELECT count(*) FROM payout_ledger_events WHERE order_id='00000000-0000-0000-0000-0000000000e1' AND reason='envelope_mailed') = 1);
SELECT pg_temp.check('wrong buyer cannot confirm', pg_temp.fails($q$SELECT confirm_envelope_received('00000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-0000000000b2')$q$, '%order not found%'));
SELECT pg_temp.check('cannot confirm an order that was never mailed', pg_temp.fails($q$SELECT confirm_envelope_received('00000000-0000-0000-0000-0000000000e2','00000000-0000-0000-0000-0000000000b2')$q$, '%not mailed%'));

-- Buyer confirms: new seller tier = 10% of $9.50 = 95 cents.
SELECT confirm_envelope_received('00000000-0000-0000-0000-0000000000e1',:B);
SELECT pg_temp.check('buyer confirmation releases the tier share', pg_temp.avail(:S) = 95);
SELECT pg_temp.check('confirming twice changes nothing', (confirm_envelope_received('00000000-0000-0000-0000-0000000000e1',:B)->>'already')::boolean AND pg_temp.avail(:S) = 95);
SELECT pg_temp.check('breakdown agrees with the balance', (seller_payout_breakdown(:S)->>'available_cents')::bigint = 95);

-- 14-day path.
SELECT mark_envelope_mailed('00000000-0000-0000-0000-0000000000e2',:S);
SELECT pg_temp.check('breakdown shows the countdown', jsonb_array_length(seller_payout_breakdown(:S)->'countdowns') = 1);
UPDATE orders SET envelope_mailed_at = now() - interval '13 days 23 hours', payout_eligible_at = now() + interval '1 hour' WHERE id='00000000-0000-0000-0000-0000000000e2';
SELECT pg_temp.check('13 days 23 hours: still not released', pg_temp.avail(:S) = 95);
UPDATE orders SET envelope_mailed_at = now() - interval '14 days', payout_eligible_at = now() WHERE id='00000000-0000-0000-0000-0000000000e2';
SELECT pg_temp.check('14 problem-free days releases the tier share', pg_temp.avail(:S) = 190);

-- A reported problem blocks release until resolved.
INSERT INTO disputes(id, order_id) VALUES ('00000000-0000-0000-0000-0000000000d1','00000000-0000-0000-0000-0000000000e2');
SELECT pg_temp.check('active dispute blocks the 14-day release', pg_temp.avail(:S) = 95);
UPDATE disputes SET closed_at = now(), status='closed' WHERE id='00000000-0000-0000-0000-0000000000d1';
SELECT pg_temp.check('closed dispute restores it', pg_temp.avail(:S) = 190);
INSERT INTO fraud_flags(id,user_id,flag_type,details) VALUES ('00000000-0000-0000-0000-0000000000f1',:S,'manual',jsonb_build_object('order_id','00000000-0000-0000-0000-0000000000e2'));
SELECT pg_temp.check('fraud flag blocks release', pg_temp.avail(:S) = 95);
UPDATE fraud_flags SET resolved_at = now() WHERE id='00000000-0000-0000-0000-0000000000f1';
UPDATE orders SET refunded_amount = 10.80 WHERE id='00000000-0000-0000-0000-0000000000e2';
SELECT pg_temp.check('refunded order releases nothing', pg_temp.avail(:S) = 95);
UPDATE orders SET refunded_amount = 0 WHERE id='00000000-0000-0000-0000-0000000000e2';

-- Payout allocation pays only the released share.
SELECT allocate_payout_to_orders(:S, 190);
SELECT pg_temp.check('payout allocation covers both envelope orders', (SELECT sum(payout_paid_amount_cents) FROM orders WHERE seller_id=:S) = 190 AND pg_temp.avail(:S) = 0);

-- Tracked orders are unchanged: carrier delivery + 4 hours.
SELECT set_order_shipping_status('00000000-0000-0000-0000-0000000000e4','in_transit','shippo_webhook');
SELECT set_order_shipping_status('00000000-0000-0000-0000-0000000000e4','delivered','shippo_webhook');
SELECT pg_temp.check('tracked order still waits 4 hours after carrier delivery',
  (SELECT payout_eligible_at > now() + interval '3 hours 59 minutes' AND envelope_mailed_at IS NULL FROM orders WHERE id='00000000-0000-0000-0000-0000000000e4') AND pg_temp.avail(:S) = 0);

-- Browsers cannot forge the evidence.
SET test.role = 'authenticated'; SET test.uid = '00000000-0000-0000-0000-00000000000a';
CREATE ROLE web_user; GRANT ALL ON orders TO web_user; GRANT USAGE ON SCHEMA auth TO web_user; GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO web_user;
SET ROLE web_user;
SELECT pg_temp.check('seller cannot set the mailing date directly', pg_temp.fails($q$UPDATE orders SET envelope_mailed_at = now() - interval '30 days' WHERE id='00000000-0000-0000-0000-0000000000e5'$q$, '%payout system%'));
SELECT pg_temp.check('nobody can fake buyer confirmation directly', pg_temp.fails($q$UPDATE orders SET buyer_received_at = now() WHERE id='00000000-0000-0000-0000-0000000000e5'$q$, '%payout system%'));
SELECT pg_temp.check('browsers cannot call the release functions', pg_temp.fails($q$SELECT mark_envelope_mailed('00000000-0000-0000-0000-0000000000e5','00000000-0000-0000-0000-00000000000a')$q$, '%permission denied%'));
RESET ROLE; RESET test.role; RESET test.uid;
\echo ALL ENVELOPE RELEASE CHECKS PASSED
