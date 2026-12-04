-- Edge cases added Dec 4 2026. Own orders (ids ...31-45), so earlier scenarios are unaffected.
INSERT INTO orders (id, buyer_id, seller_id, listing_id, stream_id, amount, shipping_amount, payment_status)
SELECT ('20000000-0000-4000-8000-0000000000' || n::text)::uuid, '00000000-0000-4000-8000-000000000061', '00000000-0000-4000-8000-000000000051',
       CASE WHEN n = 40 THEN NULL ELSE '10000000-0000-4000-8000-000000000001'::uuid END,
       CASE WHEN n = 40 THEN '30000000-0000-4000-8000-000000000001'::uuid END,
       28.00,
       CASE n WHEN 31 THEN 5.00 WHEN 32 THEN 5.01 WHEN 33 THEN 4.99 WHEN 34 THEN 0 WHEN 35 THEN 0.80 WHEN 36 THEN 8.00 WHEN 37 THEN 8.00
              WHEN 38 THEN 8.00 WHEN 39 THEN 8.00 WHEN 40 THEN 0.80 WHEN 41 THEN 8.00 WHEN 42 THEN 12.34 WHEN 43 THEN 8.00 WHEN 44 THEN 8.00 ELSE 8.00 END,
       'paid'
FROM generate_series(31, 45) n;
\set e31 '''20000000-0000-4000-8000-000000000031'''
\set e32 '''20000000-0000-4000-8000-000000000032'''
\set e33 '''20000000-0000-4000-8000-000000000033'''
\set e34 '''20000000-0000-4000-8000-000000000034'''
\set e35 '''20000000-0000-4000-8000-000000000035'''
\set e36 '''20000000-0000-4000-8000-000000000036'''
\set e37 '''20000000-0000-4000-8000-000000000037'''
\set e38 '''20000000-0000-4000-8000-000000000038'''
\set e39 '''20000000-0000-4000-8000-000000000039'''
\set e40 '''20000000-0000-4000-8000-000000000040'''
\set e41 '''20000000-0000-4000-8000-000000000041'''
\set e42 '''20000000-0000-4000-8000-000000000042'''
\set e43 '''20000000-0000-4000-8000-000000000043'''
\set e44 '''20000000-0000-4000-8000-000000000044'''
SET ROLE service_role;
SELECT ledger_fingerprint() AS fp_before \gset

-- exact break-even and one cent either side
SELECT record_label_purchase(:e31, 'etx31', 500, 'USPS', 'Ground Advantage', 'production');
UPDATE orders SET shipping_status = 'shipped', shipped_at = now() WHERE id = :e31;
SELECT t('E1 buyer paid exactly the label price: no revenue entry and no seller shortfall', posted(:e31) = 0 AND entries(:e31) = 0
  AND NOT EXISTS (SELECT 1 FROM shipping_shortfall_cases WHERE order_id = :e31 AND shortfall_cents > 0));
SELECT record_label_purchase(:e32, 'etx32', 500, 'USPS', 'Ground Advantage', 'production');
UPDATE orders SET shipping_status = 'shipped', shipped_at = now() WHERE id = :e32;
SELECT t('E2 one cent over the label price is one cent of PullBid Live revenue', posted(:e32) = 1 AND entries(:e32) = 1);
SELECT record_label_purchase(:e33, 'etx33', 500, 'USPS', 'Ground Advantage', 'production');
UPDATE orders SET shipping_status = 'shipped', shipped_at = now() WHERE id = :e33;
SELECT t('E3 one cent under is a one-cent seller shortfall, never a PullBid Live expense', posted(:e33) = 0 AND entries(:e33) = 0
  AND (SELECT state = 'seller_responsible' AND shortfall_cents = 1 FROM shipping_shortfall_cases WHERE order_id = :e33));

-- seller-chosen free shipping, and the $0.80 card envelope with an app label
SELECT record_label_purchase(:e34, 'etx34', 450, 'USPS', 'Ground Advantage', 'production');
UPDATE orders SET shipping_status = 'shipped', shipped_at = now() WHERE id = :e34;
SELECT t('E4 free shipping chosen by the seller: the whole $4.50 label is the seller''s, nothing is PullBid Live''s loss', posted(:e34) = 0
  AND (SELECT state = 'seller_responsible' AND shortfall_cents = 450 FROM shipping_shortfall_cases WHERE order_id = :e34));
SELECT record_label_purchase(:e35, 'etx35', 73, 'USPS', 'Stamp', 'production');
UPDATE orders SET shipping_status = 'shipped', shipped_at = now() WHERE id = :e35;
SELECT t('E5 $0.80 card shipping with a $0.73 label: 7 cents of revenue', posted(:e35) = 7 AND entries(:e35) = 1);
SELECT record_label_purchase(:e40, 'etx40', 485, 'USPS', 'Ground Advantage', 'production');
UPDATE orders SET shipping_status = 'shipped', shipped_at = now() WHERE id = :e40;
SELECT t('E6 Live order, buyer paid $0.80 but seller used a $4.85 tracked label: $4.05 is the seller''s, division Live', posted(:e40) = 0
  AND (SELECT state = 'seller_responsible' AND shortfall_cents = 405 AND division = 'live' FROM shipping_shortfall_cases WHERE order_id = :e40));

-- two labels on one order (split shipment), both kept
SELECT record_label_purchase(:e36, 'etx36a', 300, 'USPS', 'Ground Advantage', 'production');
SELECT record_label_purchase(:e36, 'etx36b', 350, 'USPS', 'Ground Advantage', 'production');
UPDATE orders SET shipping_status = 'shipped', shipped_at = now() WHERE id = :e36;
SELECT t('E7 two labels on one order are added together: $8.00 - $3.00 - $3.50 = $1.50', posted(:e36) = 150
  AND (SELECT label_cost_cents = 650 AND labels = 2 FROM order_shipping_position(:e36)));
SELECT record_label_purchase(:e37, 'etx37a', 500, 'USPS', 'Ground Advantage', 'production');
UPDATE orders SET shipping_status = 'shipped', shipped_at = now() WHERE id = :e37;
SELECT t('E8a first label: $3.00 revenue', posted(:e37) = 300);
SELECT record_label_purchase(:e37, 'etx37b', 450, 'USPS', 'Ground Advantage', 'production');
SELECT t('E8b a second label bought after shipping turns the $3.00 into a $1.50 seller shortfall; revenue goes back to 0, never negative',
  posted(:e37) = 0 AND (SELECT shortfall_cents = 150 AND state = 'seller_responsible' FROM shipping_shortfall_cases WHERE order_id = :e37));
SELECT t('E8c the ledger keeps both movements (+300, -300) instead of rewriting history', entries(:e37) = 2);

-- label reported only after the order was already marked shipped
UPDATE orders SET shipping_status = 'shipped', shipped_at = now() WHERE id = :e38;
SELECT t('E9a shipped with no label on record yet: nothing recorded', posted(:e38) = 0 AND entries(:e38) = 0);
SELECT record_label_purchase(:e38, 'etx38', 620, 'UPS', 'Ground', 'production');
SELECT t('E9b the label arriving late is counted straight away: $1.80', posted(:e38) = 180 AND entries(:e38) = 1);

-- order never ships
SELECT record_label_purchase(:e39, 'etx39', 500, 'USPS', 'Ground Advantage', 'production');
UPDATE orders SET status = 'cancelled' WHERE id = :e39;
SELECT t('E10 a cancelled order that never shipped earns no shipping revenue', posted(:e39) = 0 AND entries(:e39) = 0);

-- bad input is refused and records nothing
SELECT t('E11 a negative label price is refused', denied($$SELECT record_label_purchase('20000000-0000-4000-8000-000000000041', 'etx41n', -1, 'USPS', 'x', 'production')$$, ''));
SELECT t('E12 a label with no reference is refused', denied($$SELECT record_label_purchase('20000000-0000-4000-8000-000000000041', '', 500, 'USPS', 'x', 'production')$$, ''));
SELECT t('E13 an unknown environment is refused', denied($$SELECT record_label_purchase('20000000-0000-4000-8000-000000000041', 'etx41e', 500, 'USPS', 'x', 'staging')$$, ''));
SELECT t('E14 a label for an order that does not exist is not recorded', (SELECT count(*) FROM shipping_label_costs WHERE transaction_id IN ('etx41n','etx41e','')) = 0
  AND denied($$SELECT CASE WHEN record_label_purchase('20000000-0000-4000-8000-0000000000ff', 'etxff', 500, 'USPS', 'x', 'production') IN ('recorded') THEN 1 ELSE 1/0 END$$, ''));
SELECT t('E15 one label reference cannot be attached to a second order', denied($$SELECT CASE WHEN record_label_purchase('20000000-0000-4000-8000-000000000041', 'etx31', 500, 'USPS', 'Ground Advantage', 'production') = 'recorded' THEN 1 ELSE 1/0 END$$, '')
  AND NOT EXISTS (SELECT 1 FROM shipping_label_costs WHERE order_id = :e41));

-- odd cents
SELECT record_label_purchase(:e42, 'etx42', 1167, 'UPS', 'Ground', 'production');
UPDATE orders SET shipping_status = 'shipped', shipped_at = now() WHERE id = :e42;
SELECT t('E16 $12.34 collected, $11.67 label: exactly 67 cents, no rounding drift', posted(:e42) = 67);

-- test-environment labels never reach the real earnings ledger
SELECT record_label_purchase(:e43, 'etx43', 500, 'USPS', 'Ground Advantage', 'test');
UPDATE orders SET shipping_status = 'shipped', shipped_at = now() WHERE id = :e43;
SELECT t('E17 a test-mode label creates no real revenue entry', posted(:e43) = 0 AND entries(:e43) = 0);

-- delivered, then re-checked many times
SELECT record_label_purchase(:e44, 'etx44', 500, 'USPS', 'Ground Advantage', 'production');
UPDATE orders SET shipping_status = 'shipped', shipped_at = now() WHERE id = :e44;
UPDATE orders SET shipping_status = 'delivered', status = 'delivered' WHERE id = :e44;
SELECT reconcile_order_shipping_margin(:e44, 'r1'), reconcile_order_shipping_margin(:e44, 'r2'), reconcile_order_shipping_margin(:e44, 'r3');
SELECT t('E18 five re-checks after delivery still leave one $3.00 entry', posted(:e44) = 300 AND entries(:e44) = 1);

-- totals and privacy
SELECT t('E19 revenue recorded for these orders equals the sum of their surpluses only (1+7+150+0+180+67+300 = 705); shortfalls never reduce it',
  (SELECT COALESCE(sum(amount_cents), 0) FROM platform_revenue WHERE kind = 'shipping_margin' AND order_id::text LIKE '20000000-0000-4000-8000-0000000000%' AND right(order_id::text, 2)::int BETWEEN 31 AND 45) = 705);
SELECT t('E20 seller shortfalls for these orders total 1 + 450 + 405 + 150 = 1006 cents, all the seller''s',
  (SELECT sum(shortfall_cents) FROM shipping_shortfall_cases WHERE right(order_id::text, 2)::int BETWEEN 31 AND 45 AND state = 'seller_responsible') = 1006);
RESET ROLE;
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-000000000051';
SELECT t('E21 the seller still cannot read any label price', denied($$SELECT * FROM shipping_label_costs$$, '') OR (SELECT count(*) = 0 FROM shipping_label_costs));
SELECT t('E22 the seller cannot record or change a label price', denied($$SELECT record_label_purchase('20000000-0000-4000-8000-000000000045', 'etx45', 1, 'USPS', 'x', 'production')$$, ''));
SET test.uid = '00000000-0000-4000-8000-000000000061';
SELECT t('E23 the buyer cannot read any label price', denied($$SELECT * FROM shipping_label_costs$$, '') OR (SELECT count(*) = 0 FROM shipping_label_costs));
RESET ROLE;
