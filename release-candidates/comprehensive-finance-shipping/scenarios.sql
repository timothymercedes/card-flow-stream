-- Reproduce the reported lifecycle bug on a made-up order; installation must not clear this old lock.
INSERT INTO orders(id,seller_id,buyer_id,title,status,shipping_status,first_scan_at,seller_payout_amount)
 VALUES(t.m(1),t.s(1),t.s(2),'isolated old refund','pending','pending_shipment',NULL,1.9);
UPDATE orders SET payment_status='refunded',refunded_amount=2 WHERE id=t.m(1);
SELECT t.ok((SELECT count(*)=1 FROM payout_locks WHERE order_id=t.m(1) AND released_at IS NULL),'baseline recreates a stale lock after confirmed refund');
