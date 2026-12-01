\set o1 '''20000000-0000-4000-8000-000000000001'''
\set o2 '''20000000-0000-4000-8000-000000000002'''
\set o3 '''20000000-0000-4000-8000-000000000003'''
\set o4 '''20000000-0000-4000-8000-000000000004'''
\set o5 '''20000000-0000-4000-8000-000000000005'''
\set o6 '''20000000-0000-4000-8000-000000000006'''
\set o7 '''20000000-0000-4000-8000-000000000007'''
\set o8 '''20000000-0000-4000-8000-000000000008'''
\set o9 '''20000000-0000-4000-8000-000000000009'''
\set o10 '''20000000-0000-4000-8000-000000000010'''
\set o11 '''20000000-0000-4000-8000-000000000011'''
\set o12 '''20000000-0000-4000-8000-000000000012'''
\set o13 '''20000000-0000-4000-8000-000000000013'''
\set o14 '''20000000-0000-4000-8000-000000000014'''
SET ROLE service_role;

-- ===== Calculation =====
SELECT t('1 your example: label bought (buyer paid $8.00, label $5.00) is recorded', record_label_purchase(:o1, 'tx1', 500, 'USPS', 'Ground Advantage', 'production') = 'recorded');
SELECT t('2 nothing is earned before the package ships', posted(:o1) = 0);
UPDATE orders SET shipping_status = 'shipped', shipped_at = now(), status = 'shipped' WHERE id = :o1;
SELECT t('3 once shipped, $3.00 is recorded as PullBid Live shipping revenue', posted(:o1) = 300 AND entries(:o1) = 1);
SELECT t('4 the entry is PullBid Live revenue tied to the order, division Marketplace',
  (SELECT kind = 'shipping_margin' AND meta->>'division' = 'marketplace' AND meta->>'classification' = 'margin' FROM platform_revenue WHERE order_id = :o1 AND kind = 'shipping_margin'));
SELECT t('5 Live order: buyer paid $4.00, label $6.50 is recorded', record_label_purchase(:o2, 'tx2', 650, 'UPS', 'Ground', 'production') = 'recorded');
UPDATE orders SET shipping_status = 'in_transit', shipped_at = now() WHERE id = :o2;
SELECT t('6 the $2.50 shortfall is the seller''s responsibility, not a PullBid Live expense (ledger 0), division Live', posted(:o2) = 0 AND entries(:o2) = 0
  AND (SELECT state = 'seller_responsible' AND shortfall_cents = 250 AND division = 'live' AND origin = 'label_purchase' FROM shipping_shortfall_cases WHERE order_id = :o2));

-- ===== Never counted twice =====
SELECT t('7 the same label reported again is ignored', record_label_purchase(:o1, 'tx1', 500, 'USPS', 'Ground Advantage', 'production') = 'duplicate' AND posted(:o1) = 300 AND entries(:o1) = 1);
SELECT t('8 the same label reported with a different price is refused', denied($$SELECT record_label_purchase('20000000-0000-4000-8000-000000000001', 'tx1', 100, 'USPS', 'x', 'production')$$, 'Conflicting'));
UPDATE orders SET shipping_status = 'in_transit' WHERE id = :o1;
UPDATE orders SET shipping_status = 'delivered', status = 'delivered' WHERE id = :o1;
UPDATE orders SET shipping_status = 'delivered' WHERE id = :o1;
SELECT t('9 later carrier scans and repeated delivery events add nothing', posted(:o1) = 300 AND entries(:o1) = 1);
SELECT t('10 running the re-check again adds nothing', reconcile_order_shipping_margin(:o1, 'again') = 0 AND entries(:o1) = 1);

-- ===== Divisions left alone =====
SELECT t('11 PB Store order is not tracked', record_label_purchase(:o3, 'tx3', 500, 'USPS', 'x', 'production') = 'not_tracked');
SELECT t('12 PB Bazaar order is not tracked', record_label_purchase(:o12, 'tx12', 500, 'USPS', 'x', 'production') = 'not_tracked');
UPDATE orders SET shipping_status = 'shipped', shipped_at = now() WHERE id IN (:o3, :o12);
SELECT t('13 PB Store / PB Bazaar: no label cost row, no ledger entry', posted(:o3) = 0 AND posted(:o12) = 0 AND NOT EXISTS (SELECT 1 FROM shipping_label_costs WHERE order_id IN (:o3, :o12)));
UPDATE orders SET shipping_status = 'shipped', shipped_at = now() WHERE id = :o11;
SELECT t('14 order with no app label (own stamp): nothing recorded', posted(:o11) = 0 AND entries(:o11) = 0);

-- ===== Voided / refunded labels =====
SELECT record_label_purchase(:o4, 'tx4a', 500, 'USPS', 'x', 'production');
SELECT t('15 label refund requested: cost still counts until the carrier confirms', record_label_refund('tx4a', 'rf4', 'QUEUED') = 'requested'
  AND (SELECT label_cost_cents = 500 FROM order_shipping_position(:o4)));
SELECT t('16a carrier confirms the refund', record_label_refund('tx4a', 'rf4', 'SUCCESS') = 'confirmed');
SELECT t('16b label cost returns to 0', (SELECT label_cost_cents = 0 FROM order_shipping_position(:o4)));
SELECT t('17 the confirmation delivered twice is ignored', record_label_refund('tx4a', 'rf4', 'SUCCESS') = 'duplicate');
SELECT record_label_purchase(:o4, 'tx4b', 450, 'USPS', 'x', 'production');
UPDATE orders SET shipping_status = 'shipped', shipped_at = now() WHERE id = :o4;
SELECT t('18 replacement label ($4.50): margin is $8.00 - $4.50 = $3.50, the voided label is not counted', posted(:o4) = 350 AND entries(:o4) = 1);
SELECT record_label_purchase(:o13, 'tx13', 500, 'USPS', 'x', 'production');
SELECT record_label_refund('tx13', 'rf13', 'ERROR');
UPDATE orders SET shipping_status = 'shipped', shipped_at = now() WHERE id = :o13;
SELECT t('19 carrier declines a refund: the label cost stays', posted(:o13) = 300 AND (SELECT refund_status = 'denied' FROM shipping_label_costs WHERE transaction_id = 'tx13'));
SELECT t('20 a late confirmed refund after shipping is counted once (margin 800)', record_label_refund('tx13', 'rf13', 'SUCCESS') = 'confirmed' AND posted(:o13) = 800 AND entries(:o13) = 2);

-- ===== Order refunds and cancellations =====
SELECT record_label_purchase(:o5, 'tx5', 500, 'USPS', 'x', 'production');
UPDATE orders SET shipping_status = 'shipped', shipped_at = now() WHERE id = :o5;
SELECT t('21 shipped: +300', posted(:o5) = 300);
UPDATE orders SET payment_status = 'refunded', refunded_amount = 28.00 WHERE id = :o5;
SELECT t('22 full refund after shipping: the $3.00 margin is taken back and the $5.00 label goes to review, not to anyone automatically', posted(:o5) = 0 AND entries(:o5) = 2
  AND (SELECT state = 'under_review' AND shortfall_cents = 500 AND origin = 'order_refund' FROM shipping_shortfall_cases WHERE order_id = :o5));
UPDATE orders SET payment_status = 'refunded' WHERE id = :o5;
SELECT t('23 the refund reported again adds nothing', posted(:o5) = 0 AND entries(:o5) = 2 AND (SELECT count(*) = 1 FROM shipping_shortfall_events WHERE order_id = :o5));
SELECT record_label_purchase(:o6, 'tx6', 500, 'USPS', 'x', 'production');
UPDATE orders SET shipping_status = 'shipped', shipped_at = now() WHERE id = :o6;
UPDATE orders SET refunded_amount = 10.00 WHERE id = :o6;
SELECT t('24 partial refund of $10 (inside the $20 merchandise): shipping margin unchanged', posted(:o6) = 300 AND entries(:o6) = 1);
UPDATE orders SET refunded_amount = 24.00 WHERE id = :o6;
SELECT t('25 partial refund of $24: $4 of shipping returned -> margin removed, $1.00 difference under review', posted(:o6) = 0 AND entries(:o6) = 2
  AND (SELECT state = 'under_review' AND shortfall_cents = 100 FROM shipping_shortfall_cases WHERE order_id = :o6));
SELECT record_label_purchase(:o7, 'tx7', 500, 'USPS', 'x', 'production');
UPDATE orders SET status = 'cancelled' WHERE id = :o7;
SELECT t('26 cancelled before shipping while still paid: no margin taken, no loss yet (shipping still held)', posted(:o7) = 0);
UPDATE orders SET payment_status = 'refunded', refunded_amount = 28.00 WHERE id = :o7;
SELECT t('27 cancelled and refunded with a label that was paid for: $5.00 goes to review (no automatic charge, no expense yet)', posted(:o7) = 0
  AND (SELECT state = 'under_review' AND shortfall_cents = 500 AND origin = 'cancelled_order' FROM shipping_shortfall_cases WHERE order_id = :o7));
SELECT record_label_refund('tx7', 'rf7', 'SUCCESS');
SELECT t('28 the unused label is refunded by the carrier: the case is cleared', posted(:o7) = 0 AND entries(:o7) = 0
  AND (SELECT state = 'cleared' AND shortfall_cents = 0 FROM shipping_shortfall_cases WHERE order_id = :o7));

-- ===== Carrier adjustments =====
SELECT record_label_purchase(:o8, 'tx8', 500, 'USPS', 'x', 'production');
UPDATE orders SET shipping_status = 'shipped', shipped_at = now() WHERE id = :o8;
SELECT t('29 carrier re-weigh adds $1.20: margin $3.00 -> $1.80', record_label_adjustment('tx8', 120, 'adj-1', NULL, 're-weigh') = 'recorded' AND posted(:o8) = 180);
SELECT t('30 the same adjustment reported again is ignored', record_label_adjustment('tx8', 120, 'adj-1', NULL, 're-weigh') = 'duplicate' AND posted(:o8) = 180);
SELECT t('31 a carrier credit of $0.20 raises the margin to $2.00', record_label_adjustment('tx8', -20, 'adj-2') = 'recorded' AND posted(:o8) = 200);
SELECT t('32 an adjustment larger than the label cost is refused', denied($$SELECT record_label_adjustment('tx8', -9999, 'adj-3')$$, 'exceeds'));

-- ===== Test-mode labels =====
SELECT record_label_purchase(:o10, 'tx10', 500, 'USPS', 'x', 'test');
UPDATE orders SET shipping_status = 'shipped', shipped_at = now() WHERE id = :o10;
SELECT t('33 a test-mode label never enters the earnings ledger', posted(:o10) = 0 AND entries(:o10) = 0);

-- ===== Holds and withdrawal limit =====
SELECT record_label_purchase(:o9, 'tx9', 500, 'USPS', 'x', 'production');
UPDATE orders SET shipping_status = 'shipped', shipped_at = now() WHERE id = :o9;
RESET ROLE;
-- ledger now: 1000 commission + o1 300 + o4 350 + o13 800 + o8 200 + o9 300 = 2950
-- label money owed or under review: o2 250 + o5 500 + o6 100 = 850 -> withdrawable 2100
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-0000000000aa';
SELECT t('34 shipping margin is withdrawable; label money owed by sellers or under review is not (2950 - 850 = 2100)', net_earnings_cents = 2950 AND available_cents = 2100) FROM compute_platform_available();
RESET ROLE;
INSERT INTO disputes (id, order_id, status) VALUES ('40000000-0000-4000-8000-000000000001', :o9, 'open');
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-0000000000aa';
SELECT t('35 dispute opened on an order: its $3.00 margin is held, withdrawable drops to 1800', available_cents = 1800 AND net_earnings_cents = 2950) FROM compute_platform_available();
SELECT t('36 withdrawing 1 cent more than the unheld balance is refused', denied($$SELECT request_platform_payout(1801, 'platform_bank')$$, 'exceeds available'));
RESET ROLE;
UPDATE disputes SET resolved_at = now(), closed_at = now() WHERE order_id = :o9;
INSERT INTO order_cancellations (order_id, status) VALUES (:o8, 'pending');
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-0000000000aa';
SELECT t('37 dispute closed: margin released; open cancellation request holds another order ($2.00) -> 1900', available_cents = 1900) FROM compute_platform_available();
RESET ROLE;
UPDATE order_cancellations SET resolved_at = now() WHERE order_id = :o8;
UPDATE orders SET payment_status = 'chargeback' WHERE id = :o9;
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-0000000000aa';
SELECT t('38 chargeback: buyer shipping is gone, the label was used -> margin removed and $5.00 under review (2100 - 300 - 500 = 1300)', available_cents = 1300 AND posted('20000000-0000-4000-8000-000000000009') = 0) FROM compute_platform_available();
SELECT t('39 a shipping expense is never treated as a hold', (SELECT sum(on_hold_cents) FROM admin_shipping_revenue_summary()) = 0);
SELECT t('40 withdrawal within the balance works and the limit follows', (request_platform_payout(1300, 'platform_bank')).amount_cents = 1300
  AND (SELECT available_cents FROM compute_platform_available()) = 0);
RESET ROLE; DELETE FROM platform_payouts;

-- ===== Owner Finance report =====
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-0000000000aa';
SELECT t('41 report Marketplace: net equals the ledger for Marketplace orders (800 - 250 live excluded => 550)',
  net_cents = (SELECT sum(amount_cents) FROM platform_revenue pr JOIN orders o ON o.id = pr.order_id WHERE pr.kind = 'shipping_margin' AND o.stream_id IS NULL)
  AND net_cents = margin_cents - expense_cents AND environment = 'production')
  FROM admin_shipping_revenue_summary() WHERE division = 'marketplace' AND environment = 'production';
SELECT t('42 report Live on its own line: collected 400, label cost 650, seller shortfall 250, no PullBid Live expense', shipping_collected_cents = 400 AND label_cost_cents = 650 AND seller_shortfall_cents = 250 AND expense_cents = 0 AND margin_cents = 0)
  FROM admin_shipping_revenue_summary() WHERE division = 'live';
SELECT t('43 report shows the test-mode label separately (collected 800, cost 500) and it is not in the ledger', shipping_collected_cents = 800 AND label_cost_cents = 500 AND net_cents = 300)
  FROM admin_shipping_revenue_summary() WHERE environment = 'test';
SELECT t('44 report total for real money equals the shipping entries in the ledger exactly',
  (SELECT sum(net_cents) FROM admin_shipping_revenue_summary() WHERE environment = 'production') = (SELECT sum(amount_cents) FROM platform_revenue WHERE kind = 'shipping_margin'));
SELECT t('45 report: label refunds 1500 and adjustments 100 are listed', (SELECT sum(label_refunds_cents) = 1500 AND sum(adjustments_cents) = 100 FROM admin_shipping_revenue_summary() WHERE environment = 'production'));
RESET ROLE;
SET ROLE service_role;
SELECT record_label_purchase(:o14, 'tx14', 500, 'USPS', 'x', 'production');
RESET ROLE;
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-0000000000aa';
SELECT t('46 a label bought but not yet shipped shows as pending ($3.00), not as earned', (SELECT sum(pending_cents) FROM admin_shipping_revenue_summary() WHERE environment = 'production') = 300 AND posted('20000000-0000-4000-8000-000000000014') = 0);
RESET ROLE;
-- drift repair: remove nothing, but simulate a missed update by changing an order with the trigger disabled
ALTER TABLE orders DISABLE TRIGGER orders_reconcile_shipping_margin;
UPDATE orders SET shipping_status = 'shipped', shipped_at = now() WHERE id = :o14;
ALTER TABLE orders ENABLE TRIGGER orders_reconcile_shipping_margin;
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-0000000000aa';
SELECT t('47 owner re-check finds the one missed order and corrects it by $3.00', orders_corrected = 1 AND corrected_cents = 300) FROM admin_reconcile_shipping_margins();
SELECT t('48 running the re-check again corrects nothing', orders_corrected = 0) FROM admin_reconcile_shipping_margins();
RESET ROLE;

-- ===== A failure never blocks an order update =====
ALTER TABLE platform_revenue ADD CONSTRAINT tmp_block CHECK (notes NOT LIKE '%order_updated%') NOT VALID;
UPDATE orders SET refunded_amount = 26.00 WHERE id = :o14;
SELECT t('49 if recording fails, the order update still succeeds and the owner gets an alert',
  (SELECT refunded_amount = 26.00 FROM orders WHERE id = :o14) AND EXISTS (SELECT 1 FROM financial_integrity_alerts WHERE kind = 'shipping_margin_reconcile_failed' AND order_id = :o14));
ALTER TABLE platform_revenue DROP CONSTRAINT tmp_block;
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-0000000000aa';
SELECT t('50 the re-check then repairs it ($8 - $6 shipping refunded = $2 collected, label $5 -> margin removed, $3.00 under review)', corrected_cents = -300 AND posted('20000000-0000-4000-8000-000000000014') = 0) FROM admin_reconcile_shipping_margins();
RESET ROLE;

-- ===== Privacy: buyer =====
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-000000000061';
SELECT t('P1 buyer sees the shipping they paid on their order ($8.00)', (SELECT shipping_amount = 8.00 FROM orders WHERE id = :o1));
SELECT t('P2 buyer sees no label cost rows', (SELECT count(*) FROM shipping_label_costs) = 0);
SELECT t('P3 buyer sees no label cost history', (SELECT count(*) FROM shipping_label_cost_events) = 0);
SELECT t('P4 buyer sees no earnings ledger entries', (SELECT count(*) FROM platform_revenue) = 0);
SELECT t('P5 buyer cannot open the shipping revenue report', denied($$SELECT * FROM admin_shipping_revenue_summary()$$, 'owner role required'));
SELECT t('P6 buyer cannot ask for an order''s shipping position', denied($$SELECT * FROM order_shipping_position('20000000-0000-4000-8000-000000000001')$$, 'permission denied'));
SELECT t('P7 buyer''s own order row carries no label cost or margin', (SELECT bool_and(label_cost_cents IS NULL AND shipping_margin_cents IS NULL) FROM orders));
-- ===== Privacy: seller =====
SET test.uid = '00000000-0000-4000-8000-000000000051';
SELECT t('P8 seller sees shipping status, carrier and tracking on their order', (SELECT shipping_status = 'delivered' FROM orders WHERE id = :o1));
SELECT t('P9 seller sees no label cost rows', (SELECT count(*) FROM shipping_label_costs) = 0);
SELECT t('P10 seller sees no label cost history', (SELECT count(*) FROM shipping_label_cost_events) = 0);
SELECT t('P11 seller sees no earnings ledger entries (no shipping margin)', (SELECT count(*) FROM platform_revenue) = 0);
SELECT t('P12 seller cannot open the shipping revenue report', denied($$SELECT * FROM admin_shipping_revenue_summary()$$, 'owner role required'));
SELECT t('P13 seller cannot record or change a label cost', denied($$SELECT record_label_purchase('20000000-0000-4000-8000-000000000001','x',1,'a','b','production')$$, 'permission denied')
  AND denied($$SELECT record_label_adjustment('tx1', -400, 'k')$$, 'permission denied') AND denied($$SELECT record_label_refund('tx1','r','SUCCESS')$$, 'permission denied'));
SELECT t('P14 seller cannot write a label cost table row directly', denied($$INSERT INTO shipping_label_costs(transaction_id, order_id, seller_id, division, environment, cost_cents) VALUES ('z','20000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000051','marketplace','production',1)$$, 'permission denied'));
SELECT t('P15 seller cannot trigger the margin re-check', denied($$SELECT reconcile_order_shipping_margin('20000000-0000-4000-8000-000000000001')$$, 'permission denied') AND denied($$SELECT * FROM admin_reconcile_shipping_margins()$$, 'owner role required'));
SELECT t('P16 nobody can put a label cost on the order row, which the seller and buyer can read', denied($$UPDATE orders SET label_cost_cents = 500 WHERE id = '20000000-0000-4000-8000-000000000001'$$, 'orders_no_label_cost_on_order'));
RESET ROLE;
SELECT t('P17 not even the server can put a label cost or margin on the order row', denied($$UPDATE orders SET shipping_margin_cents = 300 WHERE id = '20000000-0000-4000-8000-000000000001'$$, 'orders_no_label_cost_on_order'));
INSERT INTO shipment_events (order_id, shipping_status, source, raw) VALUES (:o1, 'label_created', 'shippo_label_purchase',
  '{"tracking_number":"9400","rate":{"amount":"5.00","provider":"USPS"},"amount":"5.00","rates":[{"amount":"5.00"}]}');
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-000000000051';
SELECT t('P18 tracking history the seller can read keeps the tracking number but has the carrier price removed',
  (SELECT raw ? 'tracking_number' AND NOT raw ? 'rate' AND NOT raw ? 'amount' AND NOT raw ? 'rates' AND raw::text NOT LIKE '%5.00%' FROM shipment_events WHERE order_id = :o1));
-- ===== Privacy: unrelated member and signed-out visitor =====
SET test.uid = '00000000-0000-4000-8000-000000000071';
SELECT t('P19 another member sees no label costs, history or ledger', (SELECT count(*) FROM shipping_label_costs) + (SELECT count(*) FROM shipping_label_cost_events) + (SELECT count(*) FROM platform_revenue) = 0);
RESET ROLE; SET ROLE anon;
SELECT t('P20 a signed-out visitor cannot read label costs at all', denied($$SELECT * FROM shipping_label_costs$$, 'permission denied') AND denied($$SELECT * FROM shipping_label_cost_events$$, 'permission denied'));
SELECT t('P21 a signed-out visitor cannot call any shipping margin function', denied($$SELECT * FROM admin_shipping_revenue_summary()$$, 'permission denied')
  AND denied($$SELECT shipping_margin_on_hold_cents()$$, 'permission denied') AND denied($$SELECT order_shipping_division('20000000-0000-4000-8000-000000000001')$$, 'permission denied'));
RESET ROLE;
-- ===== Privacy: admin and owner =====
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-0000000000ad';
SELECT t('P22 an admin can read actual label costs per order', (SELECT cost_cents = 500 FROM shipping_label_costs WHERE transaction_id = 'tx1') AND (SELECT count(*) FROM shipping_label_cost_events) > 0);
SELECT t('P23 an admin cannot change a label cost', denied($$UPDATE shipping_label_costs SET cost_cents = 1$$, 'permission denied'));
SELECT t('P24 an admin cannot see platform revenue totals or the withdrawable balance (owner only, as before)',
  denied($$SELECT * FROM admin_shipping_revenue_summary()$$, 'owner role required') AND denied($$SELECT * FROM compute_platform_available()$$, 'owner role required') AND (SELECT count(*) FROM platform_revenue) = 0);
SET test.uid = '00000000-0000-4000-8000-0000000000aa';
SELECT t('P25 the owner sees label costs, collected shipping and margin', (SELECT count(*) FROM shipping_label_costs) = 12 AND (SELECT count(*) FROM admin_shipping_revenue_summary()) = 3 AND (SELECT count(*) FROM platform_revenue WHERE kind = 'shipping_margin') > 0);
SELECT t('P26 even the owner cannot edit or delete label cost history', denied($$DELETE FROM shipping_label_cost_events$$, 'permission denied'));
RESET ROLE;
SELECT t('P27 label cost history is append-only even for the server', denied($$UPDATE shipping_label_cost_events SET amount_cents = 0$$, 'append-only'));
