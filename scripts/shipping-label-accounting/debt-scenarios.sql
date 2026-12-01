DO $$ DECLARE seller uuid='00000000-0000-0000-0000-000000000010'; origin uuid='00000000-0000-0000-0000-000000000001'; future uuid='00000000-0000-0000-0000-000000000002'; BEGIN
 IF record_label_purchase(origin,475,'USPS','paid_out_label','USD')<>395 THEN RAISE EXCEPTION 'Exact debt must be 395 cents'; END IF;
 IF (SELECT outstanding_cents FROM seller_shipping_debts WHERE seller_id=seller)<>395 THEN RAISE EXCEPTION 'Debt ledger not created'; END IF;
 IF recover_seller_shipping_debt(seller,'batch1')<>100 THEN RAISE EXCEPTION 'Partial recovery must consume only 100 available cents'; END IF;
 IF (SELECT outstanding_cents FROM seller_shipping_debts WHERE seller_id=seller)<>295 THEN RAISE EXCEPTION 'Remaining debt not carried forward'; END IF;
 IF (SELECT available_cents FROM v_seller_available_balance WHERE seller_id=seller)<>0 THEN RAISE EXCEPTION 'Balance view double-counts recovered funds'; END IF;
 IF (seller_payout_breakdown(seller)->>'available_cents')::bigint<>0 THEN RAISE EXCEPTION 'Breakdown disagrees'; END IF;
 IF (SELECT shipping_debt_recovered_cents FROM orders WHERE id=future)<>100 OR EXISTS(SELECT 1 FROM orders WHERE id<>future AND shipping_debt_recovered_cents<>0) THEN RAISE EXCEPTION 'Reserved, paid-out or disputed funds were deducted'; END IF;
 IF recover_seller_shipping_debt(seller,'batch1')<>0 OR (SELECT count(*) FROM seller_shipping_recovery_allocations)<>1 THEN RAISE EXCEPTION 'Duplicate recovery'; END IF;
 IF recover_seller_shipping_debt(seller,'no_available')<>0 THEN RAISE EXCEPTION 'Unavailable funds used'; END IF;
 IF record_label_refund('paid_out_label','refund_paid_label',475,'QUEUED')<>295 THEN RAISE EXCEPTION 'Queued refund changed debt'; END IF;
 IF record_label_refund('paid_out_label','refund_paid_label',475,'SUCCESS')<>0 THEN RAISE EXCEPTION 'Confirmed refund failed'; END IF;
 IF (SELECT shipping_debt_recovered_cents FROM orders WHERE id=future)<>0 OR (SELECT available_cents FROM v_seller_available_balance WHERE seller_id=seller)<>100 THEN RAISE EXCEPTION 'Refund did not restore recovered earnings'; END IF;
 IF record_label_refund('paid_out_label','refund_paid_label',475,'SUCCESS')<>0 OR (SELECT count(*) FROM notifications)<>3 THEN RAISE EXCEPTION 'Refund retry duplicated adjustment or notice'; END IF;
 IF (SELECT payout_paid_amount_cents FROM orders WHERE id=origin)<>1000 OR EXISTS(SELECT 1 FROM orders WHERE seller_payout_amount<>10) THEN RAISE EXCEPTION 'Completed payout or gross earnings changed'; END IF;
 PERFORM record_label_purchase(origin,400,'USPS','label_after_refund','USD');
 INSERT INTO account_holds VALUES(seller,'active'); IF recover_seller_shipping_debt(seller,'held')<>0 THEN RAISE EXCEPTION 'Account hold bypassed'; END IF; DELETE FROM account_holds WHERE user_id=seller;
 INSERT INTO payout_locks VALUES(seller,NULL); IF recover_seller_shipping_debt(seller,'locked')<>0 THEN RAISE EXCEPTION 'Locked funds used'; END IF; DELETE FROM payout_locks WHERE user_id=seller;
 INSERT INTO payout_requests VALUES(seller,'processing'); IF recover_seller_shipping_debt(seller,'processing')<>0 THEN RAISE EXCEPTION 'In-flight payout funds used'; END IF; DELETE FROM payout_requests WHERE user_id=seller;
 INSERT INTO seller_trust VALUES(seller,true); IF recover_seller_shipping_debt(seller,'frozen')<>0 THEN RAISE EXCEPTION 'Frozen funds used'; END IF; DELETE FROM seller_trust WHERE user_id=seller;
 IF recover_seller_shipping_debt(seller,'new_available')<>100 THEN RAISE EXCEPTION 'Later available earnings not recovered'; END IF;
 IF (SELECT outstanding_cents FROM seller_shipping_debts WHERE seller_id=seller)<>220 THEN RAISE EXCEPTION 'Remaining future debt incorrect'; END IF;
 BEGIN UPDATE seller_shipping_debt_events SET amount_cents=0; RAISE EXCEPTION 'Audit mutation allowed'; EXCEPTION WHEN OTHERS THEN IF SQLERRM='Audit mutation allowed' THEN RAISE; END IF; END;
 IF has_function_privilege('authenticated','recover_seller_shipping_debt(uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'Browser may recover funds'; END IF;
 RAISE NOTICE 'PASS: already-paid debt, partial recovery/carry-forward, no reserved/disputed/locked/in-flight/frozen funds, duplicate recovery, refund reversal/retry, unchanged transfers/payout values, notifications and audit';
END $$;
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('test.uid','00000000-0000-0000-0000-000000000011',true);
DO $$ BEGIN IF EXISTS(SELECT 1 FROM seller_shipping_debts) OR EXISTS(SELECT 1 FROM seller_shipping_debt_events) THEN RAISE EXCEPTION 'Cross-seller debt leak'; END IF; END $$;
ROLLBACK;
DO $$ DECLARE seller uuid='00000000-0000-0000-0000-000000000010'; BEGIN
 UPDATE orders SET carrier_delivered_at=now()-interval '1 day',payout_eligible_at=now()-interval '1 hour' WHERE id='00000000-0000-0000-0000-000000000001';
 INSERT INTO orders(id,seller_id,buyer_id,stripe_payment_intent_id,carrier_delivered_at,payout_eligible_at,seller_payout_amount,payout_paid_amount_cents) VALUES
 ('00000000-0000-0000-0000-000000000005',seller,'00000000-0000-0000-0000-000000000020','pi_partial_paid',now()-interval '1 day',now()-interval '1 hour',30,100);
 IF recover_seller_shipping_debt(seller,'partly_paid_source')<>200 THEN RAISE EXCEPTION 'Only 300 released minus 100 already paid may be recovered'; END IF;
 IF (SELECT payout_paid_amount_cents FROM orders WHERE id='00000000-0000-0000-0000-000000000005')<>100 THEN RAISE EXCEPTION 'Actual paid amount mutated'; END IF;
 IF (SELECT outstanding_cents FROM seller_shipping_debts WHERE seller_id=seller)<>20 THEN RAISE EXCEPTION 'Partial carry-forward incorrect'; END IF;
 IF EXISTS(SELECT 1 FROM orders WHERE id='00000000-0000-0000-0000-000000000001' AND shipping_debt_recovered_cents<>0) THEN RAISE EXCEPTION 'Fully paid source used'; END IF;
 RAISE NOTICE 'PASS: partial paid-source cap, fully-paid exclusion, actual payout unchanged, 20 cents carried forward';
END $$;
GRANT UPDATE(shipping_debt_recovered_cents),SELECT ON orders TO authenticated;
BEGIN;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 BEGIN UPDATE orders SET shipping_debt_recovered_cents=-100; RAISE EXCEPTION 'Client recovery edit allowed'; EXCEPTION WHEN OTHERS THEN IF SQLERRM='Client recovery edit allowed' THEN RAISE; END IF; END;
END $$;
ROLLBACK;
DO $$ DECLARE seller uuid='00000000-0000-0000-0000-000000000010'; BEGIN
 IF record_label_refund('label_after_refund','refund_multiple_recoveries',400,'SUCCESS')<>0 THEN RAISE EXCEPTION 'Refund did not clear remaining debt'; END IF;
 IF EXISTS(SELECT 1 FROM orders WHERE seller_id=seller AND shipping_debt_recovered_cents<>0) THEN RAISE EXCEPTION 'Refund failed to restore all partial allocations'; END IF;
 IF (SELECT available_cents FROM v_seller_available_balance WHERE seller_id=seller)<>300 THEN RAISE EXCEPTION 'Refund did not restore 100 plus 200 available cents'; END IF;
 IF (SELECT payout_paid_amount_cents FROM orders WHERE id='00000000-0000-0000-0000-000000000005')<>100 THEN RAISE EXCEPTION 'Refund changed actual bank payout'; END IF;
 RAISE NOTICE 'PASS: confirmed refund restores multiple partial recoveries without changing actual paid-out amounts';
END $$;
