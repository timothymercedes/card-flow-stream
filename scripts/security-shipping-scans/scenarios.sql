\set A '''aaaaaaaa-0000-4000-8000-000000000001'''
\set B '''bbbbbbbb-0000-4000-8000-000000000002'''
INSERT INTO orders(id, seller_id, tracking_number, prep_status) VALUES
 ('11111111-0000-4000-8000-000000000001', :A, 'TRACKA000001', 'label_created'),
 ('22222222-0000-4000-8000-000000000002', :B, 'TRACKB000002', 'packed');
CREATE FUNCTION pg_temp.ok(cond boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF cond IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: %', label; END IF; RAISE NOTICE 'ok: %', label; END $$;
SET client_min_messages = notice;

-- Seller A scans seller B's tracking number: nothing about B's order comes back.
SELECT set_config('test.uid', :A, false);
SELECT pg_temp.ok((SELECT r.order_id IS NULL AND r.prev_status IS NULL AND r.new_status IS NULL AND r.result='unmatched'
  FROM register_shipping_scan('TRACKB000002') r), 'other seller tracking returns unmatched with no order details');
SELECT pg_temp.ok((SELECT count(*)=1 FROM shipping_scans WHERE scanned_by=:A::uuid AND order_id IS NULL AND result='unmatched'),
  'scan row carries no link to the other seller order');
SELECT pg_temp.ok((SELECT prep_status='packed' AND ready_at IS NULL FROM orders WHERE seller_id=:B::uuid), 'other seller order untouched');
-- Short-id of B's order also unmatched
SELECT pg_temp.ok((SELECT r.result='unmatched' AND r.order_id IS NULL FROM register_shipping_scan('22222222') r), 'other seller short id unmatched');
-- Own order still works
SELECT pg_temp.ok((SELECT r.result='matched' AND r.new_status='ready_for_dropoff' FROM register_shipping_scan('TRACKA000001') r), 'own tracking still matches');
SELECT pg_temp.ok((SELECT r.result='matched' FROM register_shipping_scan('11111111') r), 'own short id still matches');

-- A seller cannot mark their own order delivered.
SELECT pg_temp.ok((SELECT r.result='matched' AND r.new_status='shipped' FROM apply_ai_shipment_scan('TRACKA000001','photo','delivered') r),
  'delivered request is capped at shipped');
SELECT pg_temp.ok((SELECT prep_status='shipped' AND delivered_at IS NULL AND shipped_at IS NOT NULL FROM orders WHERE seller_id=:A::uuid),
  'delivered_at is never written by a seller scan');
SELECT pg_temp.ok((SELECT count(*)=0 FROM shipping_scans WHERE suggested_status='delivered' OR new_status='delivered'), 'no delivered scan recorded');
SELECT pg_temp.ok((SELECT r.new_status='shipped' FROM apply_ai_shipment_scan('TRACKA000001','photo','label_created') r), 'status never downgrades');
SELECT pg_temp.ok((SELECT r.result='unmatched' AND r.order_id IS NULL FROM apply_ai_shipment_scan('TRACKB000002','photo','delivered') r),
  'photo scan of other seller order changes nothing');
SELECT pg_temp.ok((SELECT prep_status='packed' AND delivered_at IS NULL FROM orders WHERE seller_id=:B::uuid), 'other seller order still untouched');
-- Carrier-confirmed delivery set elsewhere is preserved
UPDATE orders SET prep_status='delivered', delivered_at=now() WHERE seller_id=:B::uuid;
SELECT set_config('test.uid', :B, false);
SELECT pg_temp.ok((SELECT r.new_status='delivered' FROM apply_ai_shipment_scan('TRACKB000002','photo','shipped') r), 'existing delivered status is kept');
-- Signed-out callers are refused
SELECT set_config('test.uid', '', false);
DO $$ BEGIN PERFORM * FROM register_shipping_scan('TRACKA000001'); RAISE EXCEPTION 'FAIL: signed-out register allowed';
EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'Not authorized' THEN RAISE; END IF; RAISE NOTICE 'ok: signed-out register refused'; END $$;
DO $$ BEGIN PERFORM * FROM apply_ai_shipment_scan('TRACKA000001'); RAISE EXCEPTION 'FAIL: signed-out apply allowed';
EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'Not authorized' THEN RAISE; END IF; RAISE NOTICE 'ok: signed-out apply refused'; END $$;
-- A photo scan of someone else's tracking number is recorded exactly like an unknown code.
SELECT pg_temp.ok((SELECT count(*)=0 FROM shipping_scans WHERE result='mismatch'), 'no scan row reveals that another seller order exists');
