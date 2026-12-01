-- seller 51, buyer 61, unrelated member 71
INSERT INTO listings VALUES ('10000000-0000-4000-8000-000000000001','marketplace'), ('10000000-0000-4000-8000-000000000002','pb_store'), ('10000000-0000-4000-8000-000000000003','bazaar');
INSERT INTO orders (id, buyer_id, seller_id, listing_id, stream_id, amount, shipping_amount, payment_status)
SELECT ('20000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid,
       '00000000-0000-4000-8000-000000000061', '00000000-0000-4000-8000-000000000051',
       CASE n WHEN 2 THEN NULL WHEN 3 THEN '10000000-0000-4000-8000-000000000002'::uuid WHEN 12 THEN '10000000-0000-4000-8000-000000000003'::uuid ELSE '10000000-0000-4000-8000-000000000001'::uuid END,
       CASE n WHEN 2 THEN '30000000-0000-4000-8000-000000000001'::uuid END,
       CASE n WHEN 2 THEN 14.00 ELSE 28.00 END, CASE n WHEN 2 THEN 4.00 ELSE 8.00 END, 'paid'
FROM generate_series(1, 14) n;
-- existing earnings so the withdrawable balance has a baseline: 1000 commission
INSERT INTO platform_revenue (kind, amount_cents, order_id) VALUES ('marketplace_commission', 1000, '20000000-0000-4000-8000-000000000001');
