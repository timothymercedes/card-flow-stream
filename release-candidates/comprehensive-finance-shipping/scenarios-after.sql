SELECT t.ok((SELECT count(*)=1 FROM payout_locks WHERE order_id=t.m(1) AND released_at IS NULL),'installing candidate leaves every historic financial restriction untouched');
INSERT INTO orders(id,seller_id,buyer_id,title,status,shipping_status,first_scan_at,seller_payout_amount)
 VALUES(t.m(2),t.s(1),t.s(2),'isolated future refund','pending','pending_shipment',NULL,1.9);
UPDATE orders SET payment_status='refunded',refunded_amount=2 WHERE id=t.m(2);
SELECT t.ok(NOT EXISTS(SELECT 1 FROM payout_locks WHERE order_id=t.m(2)),'future confirmed refund creates no indefinite pending lock');
INSERT INTO orders(id,seller_id,buyer_id,title,status,shipping_status,first_scan_at,seller_payout_amount)
 VALUES(t.m(3),t.s(1),t.s(2),'isolated partial refund','pending','pending_shipment',NULL,1.9);
UPDATE orders SET refunded_amount=0.5 WHERE id=t.m(3);
SELECT t.ok((SELECT count(*)=1 FROM payout_locks WHERE order_id=t.m(3) AND released_at IS NULL),'unconfirmed partial refund remains locked');
SELECT lock_order_funds(t.m(3),'fraud_review');
UPDATE orders SET payment_status='refunded',refunded_amount=2 WHERE id=t.m(3);
SELECT t.ok((SELECT count(*)=1 FROM payout_locks WHERE order_id=t.m(3) AND reason='refund_pending' AND released_at IS NOT NULL),'confirmation releases only its pending-refund lock');
SELECT t.ok((SELECT count(*)=1 FROM payout_locks WHERE order_id=t.m(3) AND reason='fraud_review' AND released_at IS NULL),'fraud review survives confirmed refund');
SELECT t.ok((SELECT count(*)=1 FROM payout_lock_reconciliations WHERE order_id=t.m(3)),'release has one permanent reconciliation record');
UPDATE orders SET title='retry' WHERE id=t.m(3);
SELECT t.ok((SELECT count(*)=1 FROM payout_lock_reconciliations WHERE order_id=t.m(3)),'replay cannot release or record the same lock twice');
UPDATE orders SET status='cancelled' WHERE id=t.m(3);
SELECT t.ok((SELECT count(*)=1 FROM payout_locks WHERE order_id=t.m(3) AND reason='fraud_review' AND released_at IS NULL),'cancellation cannot clear unrelated fraud restrictions');
SELECT t.ok(t.refused('UPDATE payout_lock_reconciliations SET reason=''changed''','permanent'),'audit records cannot be edited');
SELECT t.ok(t.refused('DELETE FROM payout_lock_reconciliations','permanent'),'audit records cannot be erased');
SELECT t.ok(NOT has_table_privilege('authenticated','payout_lock_reconciliations','INSERT'),'members cannot forge reconciliation evidence');
-- Untracked receipt and completion use server time and never fabricate carrier events.
INSERT INTO orders(id,seller_id,buyer_id,title,status,shipping_status,first_scan_at,seller_payout_amount)
 VALUES(t.m(4),t.s(3),t.s(4),'isolated letter','pending','pending_shipment',NULL,1.9);
SELECT mark_envelope_mailed(t.m(4),t.s(3));
SELECT t.ok((SELECT envelope_mailed_at IS NOT NULL AND payout_eligible_at IS NULL FROM orders WHERE id=t.m(4)),'mailing is recorded but is not completion or withdrawable earnings');
SELECT t.ok(complete_untracked_orders()=0,'a new mailing cannot automatically complete early');
SELECT t.ok(t.refused(format('SELECT confirm_envelope_received(%L,%L)',t.m(4),t.s(9)),'order not found'),'another buyer cannot confirm receipt');
SELECT confirm_envelope_received(t.m(4),t.s(4));
SELECT t.ok((SELECT payout_eligible_at=buyer_received_at+interval '4 hours' FROM orders WHERE id=t.m(4)),'buyer receipt starts exactly four hours, even when receipt follows mailing immediately');
SELECT t.ok((SELECT carrier_delivered_at IS NULL AND first_scan_at IS NULL FROM orders WHERE id=t.m(4)),'buyer confirmation never becomes carrier evidence');
SELECT confirm_envelope_received(t.m(4),t.s(4));
SELECT t.ok((SELECT count(*)=1 FROM shipment_events WHERE order_id=t.m(4) AND source='buyer_confirmed'),'receipt replay writes no duplicate event');
INSERT INTO orders(id,seller_id,buyer_id,title,status,shipping_status,first_scan_at,seller_payout_amount,envelope_mailed_at)
 VALUES(t.m(5),t.s(5),t.s(6),'isolated aged letter','shipped','shipped',NULL,1.9,now()-interval '15 days'),
 (t.m(6),t.s(5),t.s(6),'isolated blocked letter','shipped','shipped',NULL,1.9,now()-interval '15 days');
INSERT INTO disputes(order_id,status,lifecycle_status) VALUES(t.m(6),'open','opened');
SELECT t.ok(complete_untracked_orders()=1,'only the old problem-free letter automatically completes');
SELECT t.ok((SELECT status='completed' AND untracked_completed_at IS NOT NULL AND payout_eligible_at=untracked_completed_at+interval '4 hours' AND carrier_delivered_at IS NULL AND delivered_at IS NULL FROM orders WHERE id=t.m(5)),'automatic completion has its own timestamp and four-hour delay, never physical-delivery proof');
SELECT t.ok((SELECT untracked_completed_at IS NULL AND payout_eligible_at IS NULL FROM orders WHERE id=t.m(6)),'an open dispute blocks automatic completion and release');
SELECT t.ok(complete_untracked_orders()=0,'completion retry is idempotent');
SELECT t.ok((SELECT completed_deliveries=1 FROM seller_trust WHERE user_id=t.s(5)),'trust recognizes eligible untracked completion and excludes the disputed sibling');
SELECT t.ok(NOT has_function_privilege('authenticated','complete_untracked_orders(integer)','EXECUTE'),'members cannot run automatic completion');
SET ROLE authenticated;
SELECT t.ok(t.refused(format('UPDATE orders SET untracked_completed_at=now() WHERE id=%L',t.m(6)),'Only trusted completion'),'a member cannot forge completion evidence');
RESET ROLE;
SELECT count(*) || ' CHECKS PASSED' FROM t.passed;
