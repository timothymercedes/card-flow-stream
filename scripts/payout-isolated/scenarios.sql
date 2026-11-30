\set ON_ERROR_STOP 1
CREATE FUNCTION pg_temp.check(_name text, _ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT _ok THEN RAISE EXCEPTION 'FAIL: %', _name; END IF; RAISE NOTICE 'PASS: %', _name; END $$;
INSERT INTO user_roles VALUES ('00000000-0000-0000-0000-0000000000ad','admin');
INSERT INTO profiles(id) VALUES ('00000000-0000-0000-0000-0000000000b1'),('00000000-0000-0000-0000-0000000000b2');
-- Seller S, buyer B. Five clean orders.
DO $$ DECLARE s uuid := '00000000-0000-0000-0000-00000000000a'; b uuid := '00000000-0000-0000-0000-0000000000b1'; o uuid; i int;
BEGIN FOR i IN 1..5 LOOP
  INSERT INTO orders(seller_id,buyer_id,created_at,tracking_number) VALUES (s, CASE WHEN i%2=0 THEN b ELSE '00000000-0000-0000-0000-0000000000b2' END, now()-interval '20 days'*i, '94001111111111111111'||i) RETURNING id INTO o;
  PERFORM set_order_shipping_status(o,'in_transit','shippo_webhook');
  UPDATE orders SET first_scan_at = now()-interval '3 days' WHERE id=o;
END LOOP; END $$;
SELECT pg_temp.check('in transit does not release funds', (SELECT count(*) FROM orders WHERE payout_eligible_at IS NOT NULL)=0);
-- Seller self-scan can't mark carrier delivery
UPDATE orders SET delivered_at=now(), status='delivered' WHERE id=(SELECT id FROM orders LIMIT 1);
SELECT pg_temp.check('seller-entered delivery does not start countdown', (SELECT count(*) FROM orders WHERE carrier_delivered_at IS NOT NULL)=0);
SELECT set_order_shipping_status(id,'delivered','manual') FROM orders;
SELECT pg_temp.check('non-carrier delivered source ignored', (SELECT count(*) FROM orders WHERE carrier_delivered_at IS NOT NULL)=0);
SELECT set_order_shipping_status(id,'delivered','shippo_webhook') FROM orders;
SELECT pg_temp.check('carrier delivery starts 4h countdown', (SELECT bool_and(payout_eligible_at BETWEEN now()+interval '3 hours 59 minutes' AND now()+interval '4 hours 1 minute') FROM orders));
SELECT pg_temp.check('clean first five pass screening, no holds', (SELECT count(*) FROM payout_ledger_events WHERE event='screening_passed')=5 AND (SELECT count(*) FROM orders WHERE payout_held)=0);
SELECT pg_temp.check('nothing available before 4h', NOT EXISTS (SELECT 1 FROM v_seller_available_balance));
UPDATE orders SET payout_eligible_at = now()-interval '1 minute';
SELECT pg_temp.check('new seller tier 10%: 5 x $100 -> $50 available', (SELECT available_cents FROM v_seller_available_balance)=5000);
SELECT pg_temp.check('breakdown agrees', (seller_payout_breakdown('00000000-0000-0000-0000-00000000000a')->>'available_cents')::int=5000
  AND (seller_payout_breakdown('00000000-0000-0000-0000-00000000000a')->>'pending_cents')::int=45000);
-- Dispute blocks
INSERT INTO disputes(order_id) SELECT id FROM orders ORDER BY created_at LIMIT 1;
SELECT pg_temp.check('active dispute removes that order', (SELECT available_cents FROM v_seller_available_balance)=4000
  AND (seller_payout_breakdown('00000000-0000-0000-0000-00000000000a')->>'on_hold_cents')::int=10000);
-- Allocation pays released share only, no over-allocation
SELECT allocate_payout_to_orders('00000000-0000-0000-0000-00000000000a', 4000);
SELECT pg_temp.check('after paying $40, nothing left', COALESCE((SELECT available_cents FROM v_seller_available_balance),0)=0);
SELECT pg_temp.check('allocation recorded in ledger', (SELECT count(*) FROM payout_ledger_events WHERE event='payout_allocated')=4);
-- Tier pct
SELECT pg_temp.check('tier table', payout_tier_pct(0)=10 AND payout_tier_pct(49)=10 AND payout_tier_pct(50)=30 AND payout_tier_pct(74)=30 AND payout_tier_pct(75)=70 AND payout_tier_pct(99)=70 AND payout_tier_pct(100)=95 AND payout_tier_pct(500)=95);
UPDATE seller_trust SET instant_release_pct=30;
SELECT pg_temp.check('higher tier unlocks more of already-delivered orders', (SELECT available_cents FROM v_seller_available_balance)=8000);
UPDATE seller_trust SET frozen=true;
SELECT pg_temp.check('frozen seller -> nothing available', COALESCE((SELECT available_cents FROM v_seller_available_balance),0)=0);
UPDATE seller_trust SET frozen=false, instant_release_pct=10;
-- 6th delivery: not enhanced
INSERT INTO orders(seller_id,buyer_id,amount,first_scan_at) VALUES ('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-0000000000b1',5000, now()-interval '1 hour');
SELECT set_order_shipping_status(id,'delivered','shippo_webhook') FROM orders WHERE amount=5000;
SELECT pg_temp.check('6th delivery skips enhanced screening', (SELECT payout_held FROM orders WHERE amount=5000)=false);
-- New seller risky first order
INSERT INTO account_link_reviews VALUES ('00000000-0000-0000-0000-00000000000c','00000000-0000-0000-0000-0000000000b1','open');
INSERT INTO orders(seller_id,buyer_id,amount,first_scan_at) VALUES ('00000000-0000-0000-0000-00000000000c','00000000-0000-0000-0000-0000000000b1',80, now()-interval '2 days');
SELECT set_order_shipping_status(id,'delivered','shippo_webhook') FROM orders WHERE seller_id='00000000-0000-0000-0000-00000000000c';
SELECT pg_temp.check('linked buyer/seller -> hold + flag + admin notified',
  (SELECT payout_held FROM orders WHERE seller_id='00000000-0000-0000-0000-00000000000c')
  AND EXISTS (SELECT 1 FROM fraud_flags WHERE flag_type='new_seller_screening')
  AND EXISTS (SELECT 1 FROM notifications WHERE user_id='00000000-0000-0000-0000-0000000000ad'));
UPDATE orders SET payout_eligible_at=now()-interval '1 minute' WHERE seller_id='00000000-0000-0000-0000-00000000000c';
SELECT pg_temp.check('held funds not available', NOT EXISTS (SELECT 1 FROM v_seller_available_balance WHERE seller_id='00000000-0000-0000-0000-00000000000c'));
-- Non-admin cannot decide
DO $$ BEGIN PERFORM admin_decide_payout_hold('00000000-0000-0000-0000-0000000000b1',(SELECT id FROM orders WHERE seller_id='00000000-0000-0000-0000-00000000000c'),'release','looks fine');
  RAISE EXCEPTION 'FAIL: non-admin released'; EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; RAISE NOTICE 'PASS: non-admin refused'; END $$;
DO $$ BEGIN PERFORM admin_decide_payout_hold('00000000-0000-0000-0000-0000000000ad',(SELECT id FROM orders WHERE seller_id='00000000-0000-0000-0000-00000000000c'),'release','');
  RAISE EXCEPTION 'FAIL: no reason'; EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; RAISE NOTICE 'PASS: reason required'; END $$;
SELECT admin_decide_payout_hold('00000000-0000-0000-0000-0000000000ad',(SELECT id FROM orders WHERE seller_id='00000000-0000-0000-0000-00000000000c'),'release','Verified buyer is unrelated');
SELECT pg_temp.check('admin release with audit -> funds available at tier', (SELECT available_cents FROM v_seller_available_balance WHERE seller_id='00000000-0000-0000-0000-00000000000c')=1000
  AND EXISTS (SELECT 1 FROM payout_ledger_events WHERE event='hold_released' AND actor_id='00000000-0000-0000-0000-0000000000ad'));
-- Admin cannot release a disputed order
DO $$ BEGIN PERFORM admin_decide_payout_hold('00000000-0000-0000-0000-0000000000ad',(SELECT d.order_id FROM disputes d LIMIT 1),'release','override please');
  RAISE EXCEPTION 'FAIL: dispute bypassed'; EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; RAISE NOTICE 'PASS: dispute cannot be bypassed'; END $$;
-- Reused tracking blocks
INSERT INTO fraud_flags(user_id,flag_type,severity,details) SELECT seller_id,'tracking_reuse','high',jsonb_build_object('order_id',id) FROM orders WHERE amount=5000;
SELECT pg_temp.check('fraud flag on order blocks release', (seller_payout_breakdown('00000000-0000-0000-0000-00000000000a')->'holds') @> '[{"reason":"fraud_flag"}]');
-- Lost package withdraws eligibility
SELECT set_order_shipping_status(id,'lost_package','shippo_webhook') FROM orders WHERE seller_id='00000000-0000-0000-0000-00000000000c';
SELECT pg_temp.check('lost package withdraws release', NOT EXISTS (SELECT 1 FROM v_seller_available_balance WHERE seller_id='00000000-0000-0000-0000-00000000000c'));
-- Client cannot touch payout fields
SET test.uid = '00000000-0000-0000-0000-00000000000a'; SET test.role = 'authenticated';
GRANT USAGE ON SCHEMA auth TO authenticated; GRANT SELECT, UPDATE ON public.orders TO authenticated;
SET ROLE authenticated;
DO $$ BEGIN UPDATE public.orders SET payout_eligible_at=now() - interval '1 day' WHERE amount=5000;
  RAISE EXCEPTION 'FAIL: client edited payout'; EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; RAISE NOTICE 'PASS: client blocked from payout fields'; END $$;
RESET ROLE;
DO $$ BEGIN UPDATE payout_ledger_events SET reason='x';
  RAISE EXCEPTION 'FAIL: ledger mutable'; EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; RAISE NOTICE 'PASS: ledger append-only'; END $$;
