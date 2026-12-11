-- Earnings release connected to shipping holds, recoveries, dispute outcomes and returns. Throwaway database only.
-- Runs after scenarios.sql, on sellers of its own, through the release step the app calls (pickup_settle_debt_from_available).
\set s3 '''00000000-0000-4000-8000-000000000053'''
\set s4 '''00000000-0000-4000-8000-000000000054'''
\set s5 '''00000000-0000-4000-8000-000000000055'''
\set e1 '''20000000-0000-4000-8000-000000000050'''
\set e2 '''20000000-0000-4000-8000-000000000051'''
\set e3 '''20000000-0000-4000-8000-000000000052'''
\set e4 '''20000000-0000-4000-8000-000000000053'''
\set e5 '''20000000-0000-4000-8000-000000000054'''
\set e6 '''20000000-0000-4000-8000-000000000055'''
\set e7 '''20000000-0000-4000-8000-000000000056'''
RESET ROLE;
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-0000000000aa';
SELECT set_shipping_recovery_settings(true, 72);
RESET ROLE;
-- an order whose earnings are released: $100.00 of earnings, of which the seller's tier (10%) makes $10.00 available
CREATE FUNCTION deliv(_n int, _seller uuid) RETURNS uuid LANGUAGE plpgsql AS $$ DECLARE o uuid; BEGIN o := mk(_n, _seller);
  UPDATE orders SET seller_payout_amount = 100, carrier_delivered_at = now(), payout_eligible_at = now() - interval '1 minute' WHERE id = o; RETURN o; END $$;
CREATE FUNCTION avail(_s uuid) RETURNS bigint LANGUAGE sql AS $$ SELECT COALESCE((SELECT available_cents FROM v_seller_available_balance WHERE seller_id = _s), 0)::bigint $$;
CREATE FUNCTION led(_s uuid, _reason text) RETURNS bigint LANGUAGE sql AS $$ SELECT COALESCE(sum(amount_cents),0)::bigint FROM payout_ledger_events WHERE seller_id = _s AND reason = _reason $$;
CREATE FUNCTION settle(_s uuid, _k text, _f text) RETURNS int LANGUAGE sql AS $$ SELECT COALESCE((pickup_settle_debt_from_available(_s, _k)->>_f)::int, 0) $$;
SELECT deliv(50, :s3); SELECT deliv(51, :s3); SELECT deliv(52, :s3); SELECT deliv(53, :s3);

-- ===== A hold during the dispute time comes out of what can be withdrawn; it is not a deduction =====
SELECT ship(:e1, 'e50', 200);
SELECT pickup_settle_debt_from_available(:s3, 'e-k1') AS r \gset
SELECT t('E1 a seller with $40.00 available and a $1.20 difference inside the dispute time: the release keeps back $1.20, so $38.80 can be withdrawn; nothing is deducted or owed',
  (:'r'::jsonb->>'held_cents')::int = 120 AND (:'r'::jsonb->>'recovered_cents')::int = 0 AND avail(:s3) = 3880 AND held_for(:e1) = 120 AND seller_debt_balance(:s3) = 0
  AND led(:s3, 'shipping_amount_held') = 120 AND led(:s3, 'seller_debt_recovered') = 0 AND (SELECT recovered_cents = 0 FROM shipping_shortfall_cases WHERE order_id = :e1));
SELECT settle(:s3, 'e-k1', 'held_cents') AS a \gset
SELECT settle(:s3, 'e-k1b', 'held_cents') AS b \gset
SELECT t('E2 the same release asked again, and the next release, keep back nothing more', :a = 120 AND :b = 0 AND avail(:s3) = 3880 AND led(:s3, 'shipping_amount_held') = 120
  AND (SELECT count(*) = 1 FROM seller_shipping_holds WHERE order_id = :e1));
SELECT age_case(:e1); SELECT shipping_shortfall_debts_due();
SELECT pickup_settle_debt_from_available(:s3, 'e-k2') AS r \gset
SELECT t('E3 the dispute time ends undisputed: the held $1.20 settles the amount once; the next release takes nothing a second time and the seller owes nothing',
  (:'r'::jsonb->>'recovered_cents')::int = 0 AND (:'r'::jsonb->>'held_cents')::int = 0 AND avail(:s3) = 3880 AND seller_debt_balance(:s3) = 0 AND held_for(:e1) = 0
  AND led(:s3, 'seller_debt_recovered') = 0 AND (SELECT recovered_cents = 120 FROM shipping_shortfall_cases WHERE order_id = :e1) AND ev(:e1, 'hold_applied') = 120);

-- ===== A dispute keeps the existing hold and adds none; the decision gives back what is not owed =====
SELECT ship(:e2, 'e51', 200);
SELECT settle(:s3, 'e-k3', 'held_cents') AS h \gset
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-000000000053';
SELECT dispute_shipping_shortfall(:e2, 'The weight I entered matches the package; please review.');
RESET ROLE; SELECT age_case(:e2); SELECT shipping_shortfall_debts_due();
SELECT pickup_settle_debt_from_available(:s3, 'e-k4') AS r \gset
SELECT settle(:s3, 'e-k4b', 'held_cents') AS h2 \gset
SELECT t('E4 while the seller''s dispute is reviewed the $1.20 already held stays held; later releases place no additional hold for it and deduct nothing',
  :h = 120 AND (:'r'::jsonb->>'held_cents')::int = 0 AND (:'r'::jsonb->>'recovered_cents')::int = 0 AND :h2 = 0 AND held_for(:e2) = 120 AND avail(:s3) = 3760
  AND (SELECT count(*) = 1 FROM seller_shipping_holds WHERE order_id = :e2) AND debt_for(:e2) = 0 AND seller_debt_balance(:s3) = 0);
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-0000000000aa';
SELECT admin_decide_shipping_shortfall(:e2, 120, 'carrier_integration_error', 'The difference came from our carrier connection. PullBid Live pays it.');
RESET ROLE;
SELECT pickup_settle_debt_from_available(:s3, 'e-k5') AS r \gset
SELECT t('E5 the reviewer decides the seller owes nothing: the held $1.20 goes back to available earnings at the next release, on the order it was kept from',
  (:'r'::jsonb->>'returned_cents')::int = 120 AND avail(:s3) = 3880 AND held_for(:e2) = 0 AND led(:s3, 'shipping_amount_returned') = 120
  AND (SELECT count(*) = 0 FROM seller_earnings_credits WHERE seller_id = :s3 AND used_cents < amount_cents)
  AND EXISTS (SELECT 1 FROM notifications WHERE user_id = :s3 AND body LIKE '$1.20 for a shipping cost difference was added back to your available earnings%'));
SELECT settle(:s3, 'e-k5', 'returned_cents') AS a \gset
SELECT settle(:s3, 'e-k5b', 'returned_cents') AS b \gset
SELECT t('E6 the same return asked again, and the next release, give nothing back twice', :a = 0 AND :b = 0 AND avail(:s3) = 3880 AND led(:s3, 'shipping_amount_returned') = 120);
SELECT ship(:e3, 'e52', 200);
SELECT settle(:s3, 'e-k6', 'held_cents') AS h \gset
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-000000000053';
SELECT dispute_shipping_shortfall(:e3, 'Part of this difference is not mine; please review.');
SET test.uid = '00000000-0000-4000-8000-0000000000aa';
SELECT admin_decide_shipping_shortfall(:e3, 100, 'carrier_integration_error', 'PullBid Live pays $1.00 of it; $0.20 remains yours.');
RESET ROLE;
SELECT pickup_settle_debt_from_available(:s3, 'e-k7') AS r \gset
SELECT t('E7 a partial decision: $0.20 of the held amount settles the seller''s share and the other $1.00 returns; the seller ends $0.20 down, exactly',
  :h = 120 AND (:'r'::jsonb->>'returned_cents')::int = 100 AND (:'r'::jsonb->>'recovered_cents')::int = 0 AND avail(:s3) = 3860 AND seller_debt_balance(:s3) = 0
  AND (SELECT recovered_cents = 20 FROM shipping_shortfall_cases WHERE order_id = :e3) AND held_for(:e3) = 0);

-- ===== A recovery, then an excessive deduction corrected =====
SELECT ship(:e4, 'e53', 200); SELECT age_case(:e4); SELECT shipping_shortfall_debts_due();
SELECT pickup_settle_debt_from_available(:s3, 'e-k8') AS r \gset
SELECT t('E8 an undisputed $1.20 is recovered from available earnings once and can no longer be withdrawn',
  (:'r'::jsonb->>'recovered_cents')::int = 120 AND (:'r'::jsonb->>'held_cents')::int = 0 AND avail(:s3) = 3740 AND led(:s3, 'seller_debt_recovered') = 120
  AND seller_debt_balance(:s3) = 0 AND (SELECT recovered_cents = 120 FROM shipping_shortfall_cases WHERE order_id = :e4));
SELECT record_label_refund('e53', 'rf-e53', 'SUCCESS'); SELECT shipping_shortfall_debts_due();
SELECT pickup_settle_debt_from_available(:s3, 'e-k9') AS r \gset
SELECT t('E9 the carrier later refunds that label: the $1.20 taken is an excessive deduction and returns to available earnings at the next release',
  (:'r'::jsonb->>'returned_cents')::int = 120 AND avail(:s3) = 3860 AND ev(:e4, 'returned_credit') = 120 AND led(:s3, 'shipping_amount_returned') = 340
  AND (SELECT recovered_cents = 0 FROM shipping_shortfall_cases WHERE order_id = :e4));
SELECT t('E10 the payout record adds up: what the orders show as used equals amounts recovered plus amounts held less amounts returned, and no order goes below zero or above its released share',
  (SELECT sum(COALESCE(payout_paid_amount_cents,0)) FROM orders WHERE seller_id = :s3) = led(:s3, 'seller_debt_recovered') + led(:s3, 'shipping_amount_held') - led(:s3, 'shipping_amount_returned')
  AND (SELECT bool_and(COALESCE(payout_paid_amount_cents,0) BETWEEN 0 AND floor(seller_payout_amount * 10)) FROM orders WHERE seller_id = :s3 AND seller_payout_amount IS NOT NULL)
  AND (SELECT sum(COALESCE(payout_paid_amount_cents,0)) = 140 FROM orders WHERE seller_id = :s3));

-- ===== The scheduled release visits sellers who owe nothing yet =====
SELECT deliv(54, :s4); SELECT ship(:e5, 'e54', 200);
SELECT pickup_recover_debts_due() AS r \gset
SELECT pickup_recover_debts_due() AS r2 \gset
SELECT t('E11 the scheduled release keeps back the $1.20 for a seller who owes nothing yet, once; a second run keeps back nothing more',
  (:'r'::jsonb->>'held_cents')::int = 120 AND (:'r2'::jsonb->>'held_cents')::int = 0 AND avail(:s4) = 880 AND held_for(:e5) = 120 AND seller_debt_balance(:s4) = 0);
-- ===== An amount that cannot be placed right now waits; it is never lost =====
SELECT record_label_refund('e54', 'rf-e54', 'SUCCESS'); SELECT shipping_shortfall_debts_due();
UPDATE orders SET payout_held = true WHERE id = :e5;
SELECT pickup_settle_debt_from_available(:s4, 'e-k10') AS r \gset
SELECT t('E12 the order it was kept from is on hold for another reason: the $1.20 waits for the next release instead of being lost or placed on another order',
  (:'r'::jsonb->>'returned_cents')::int = 0 AND (:'r'::jsonb->>'carried_cents')::int = 120
  AND (SELECT sum(amount_cents - used_cents) = 120 AND bool_and(environment = 'production') FILTER (WHERE used_cents < amount_cents) FROM seller_earnings_credits WHERE seller_id = :s4) AND led(:s4, 'shipping_amount_returned') = 0);
UPDATE orders SET payout_held = false WHERE id = :e5;
SELECT pickup_recover_debts_due() AS r \gset
SELECT t('E13 once that order is free again the scheduled release returns the $1.20, once', (:'r'::jsonb->>'returned_cents')::int = 120 AND avail(:s4) = 1000
  AND (SELECT COALESCE(sum(amount_cents - used_cents),0) = 0 FROM seller_earnings_credits WHERE seller_id = :s4) AND (pickup_recover_debts_due()->>'returned_cents')::int = 0);

-- ===== Money already promised to a withdrawal, and other sellers, are never touched =====
SELECT deliv(55, :s5); SELECT deliv(56, :s5);
INSERT INTO payout_requests(user_id, amount_cents) VALUES (:s5, 2000);
SELECT ship(:e6, 'e55', 200);
SELECT pickup_settle_debt_from_available(:s5, 'e-k11') AS r \gset
SELECT t('E14 earnings already promised to a withdrawal in progress are not held', (:'r'::jsonb->>'held_cents')::int = 0 AND held_for(:e6) = 0 AND avail(:s5) = 2000);
UPDATE payout_requests SET status = 'completed' WHERE user_id = :s5;
UPDATE orders SET payout_paid_amount_cents = 1000 WHERE id = :e7;
SELECT pickup_settle_debt_from_available(:s5, 'e-k12') AS r \gset
SELECT t('E15 with part of the earnings paid out, the next release holds the $1.20 from what is left, and only from that seller',
  (:'r'::jsonb->>'held_cents')::int = 120 AND avail(:s5) = 880 AND avail(:s3) = 3860 AND avail(:s4) = 1000
  AND (SELECT bool_and(seller_id = :s5) FROM payout_ledger_events WHERE details->>'reference' = 'e-k12'));
UPDATE pickup_protection_settings SET enabled = false;
SELECT pickup_settle_debt_from_available(:s5, 'e-k13') AS r \gset
SELECT t('E16 with the programme off the release step changes nothing', (:'r'::jsonb->>'recovered_cents')::int = 0 AND avail(:s5) = 880 AND led(:s5, 'shipping_amount_held') = 120);
UPDATE pickup_protection_settings SET enabled = true;
