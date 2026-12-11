-- Shipping shortfall recovery scenarios. Throwaway database only.
\set o1 '''20000000-0000-4000-8000-000000000015'''
\set o2 '''20000000-0000-4000-8000-000000000016'''
\set o3 '''20000000-0000-4000-8000-000000000017'''
\set o4 '''20000000-0000-4000-8000-000000000018'''
\set o5 '''20000000-0000-4000-8000-000000000019'''
\set o6 '''20000000-0000-4000-8000-000000000020'''
\set o7 '''20000000-0000-4000-8000-000000000021'''
\set o8 '''20000000-0000-4000-8000-000000000022'''
\set o9 '''20000000-0000-4000-8000-000000000023'''
\set o10 '''20000000-0000-4000-8000-000000000024'''
\set seller '''00000000-0000-4000-8000-000000000051'''
\set other '''00000000-0000-4000-8000-000000000052'''
\set member '''00000000-0000-4000-8000-000000000071'''
\set owner '''00000000-0000-4000-8000-0000000000aa'''
RESET ROLE;
UPDATE orders SET amount = 5.80, shipping_amount = 0.80 WHERE id::text LIKE '20000000-0000-4000-8000-0000000000%' AND right(id::text, 2)::int BETWEEN 15 AND 26;
UPDATE orders SET seller_id = :other WHERE id = :o10;
CREATE FUNCTION ship(_o uuid, _tx text, _cents bigint, _env text DEFAULT 'production') RETURNS void LANGUAGE plpgsql AS $$
BEGIN PERFORM record_label_purchase(_o, _tx, _cents, 'USPS', 'Ground Advantage', _env);
  UPDATE orders SET shipping_status = 'shipped', shipped_at = now() WHERE id = _o;
  PERFORM sync_shipping_shortfall_case(_o, _env); END $$;
CREATE FUNCTION age_case(_o uuid) RETURNS void LANGUAGE sql AS $$ UPDATE shipping_shortfall_cases SET created_at = now() - interval '73 hours' WHERE order_id = _o $$;
CREATE FUNCTION debt_for(_o uuid) RETURNS bigint LANGUAGE sql AS $$ SELECT COALESCE(sum(amount_cents),0)::bigint FROM seller_debts WHERE order_id = _o AND kind = 'shipping_adjustment' $$;
CREATE FUNCTION mk(_n int, _seller uuid) RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO orders (id, buyer_id, seller_id, listing_id, amount, shipping_amount, payment_status)
  VALUES (('20000000-0000-4000-8000-0000000000' || lpad(_n::text, 2, '0'))::uuid, '00000000-0000-4000-8000-000000000061', _seller, '10000000-0000-4000-8000-000000000001', 5.80, 0.80, 'paid') RETURNING id $$;
CREATE FUNCTION held_for(_o uuid) RETURNS bigint LANGUAGE sql AS $$ SELECT COALESCE(sum(amount_cents - applied_cents - released_cents),0)::bigint FROM seller_shipping_holds WHERE order_id = _o $$;
CREATE FUNCTION ev(_o uuid, _kind text) RETURNS bigint LANGUAGE sql AS $$ SELECT COALESCE(sum(amount_cents),0)::bigint FROM shipping_shortfall_debt_events WHERE order_id = _o AND kind = _kind $$;

-- ===== Off by default =====
SELECT ship(:o1, 'b1', 200);
SELECT (shipping_shortfall_debts_due()->>'off')::boolean AS r \gset
SELECT t('B1 switched off (as installed): a $1.20 shortfall is recorded for the seller but nothing is added to Amounts Owed',
  (SELECT state = 'seller_responsible' AND shortfall_cents = 120 FROM shipping_shortfall_cases WHERE order_id = :o1) AND debt_for(:o1) = 0 AND :'r'::boolean);
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-000000000051';
SELECT t('B2 a seller cannot switch recovery on or change the dispute time', denied($$SELECT set_shipping_recovery_settings(true, 0)$$, 'owner only'));
SET test.uid = '00000000-0000-4000-8000-0000000000aa';
SELECT set_shipping_recovery_settings(true, 72);
RESET ROLE;
SELECT t('B3 the Owner switches it on; the change is kept in a permanent history', (SELECT enabled AND dispute_window_hours = 72 FROM shipping_recovery_settings)
  AND (SELECT count(*) = 1 AND bool_and(changed_by = :owner) FROM shipping_recovery_settings_history));

-- ===== Dispute time, posting once, recovery once =====
SELECT (shipping_shortfall_debts_due()->>'posted_cents')::int AS r \gset
SELECT t('B4 inside the 72-hour dispute time nothing is owed yet', :r = 0 AND seller_debt_balance(:seller) = 0);
SELECT age_case(:o1);
SELECT (shipping_shortfall_debts_due()->>'posted_cents')::int AS r \gset
SELECT t('B5 after the dispute time the $1.20 is added to Amounts Owed, itemized against its order', :r = 120
  AND (SELECT count(*) = 1 AND bool_and(kind = 'shipping_adjustment' AND amount_cents = 120 AND recovered_cents = 0 AND seller_id = :seller AND note LIKE 'Shipping label%') FROM seller_debts WHERE order_id = :o1)
  AND ev(:o1, 'posted') = 120);
SELECT t('B6 the seller is told it was added', EXISTS (SELECT 1 FROM notifications WHERE user_id = :seller AND body LIKE '%$1.20 was added to Amounts Owed%'));
SELECT shipping_shortfall_debts_due(); SELECT shipping_shortfall_debts_due(); SELECT sync_shipping_shortfall_case(:o1, 'production'); SELECT reconcile_order_shipping_margin(:o1, 'again');
SELECT t('B7 repeated runs, re-checks and duplicate label events never add it twice', (SELECT count(*) = 1 FROM seller_debts WHERE order_id = :o1) AND debt_for(:o1) = 120 AND seller_debt_balance(:seller) = 120);
SELECT (recover_seller_debt(:seller, 100, NULL, 'k1')->>'recovered_cents')::int AS r \gset
SELECT t('B8 $1.00 of earnings released: $1.00 recovered, the shipping case shows $1.00 settled', :r = 100
  AND (SELECT recovered_cents = 100 FROM shipping_shortfall_cases WHERE order_id = :o1) AND ev(:o1, 'recovered') = 100 AND seller_debt_balance(:seller) = 20);
SELECT (recover_seller_debt(:seller, 100, NULL, 'k1')->>'already')::boolean AS r \gset
SELECT t('B9 the same release replayed recovers nothing more', :'r'::boolean
  AND (SELECT recovered_cents = 100 FROM shipping_shortfall_cases WHERE order_id = :o1) AND ev(:o1, 'recovered') = 100 AND seller_debt_balance(:seller) = 20);
SELECT (r->>'recovered_cents')::int = 20 AND (r->>'payable_cents')::int = 480 AS r FROM recover_seller_debt(:seller, 500, NULL, 'k2') r \gset
SELECT t('B10 next release of $5.00: only the remaining $0.20 is taken, $4.80 stays payable, nothing is over-collected',
  :'r'::boolean
  AND (SELECT recovered_cents = 120 FROM shipping_shortfall_cases WHERE order_id = :o1) AND seller_debt_balance(:seller) = 0);

-- ===== Disputes and reviews =====
SELECT ship(:o2, 'b2', 200);
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-000000000051';
SELECT dispute_shipping_shortfall(:o2, 'The weight I entered matches the package I shipped.');
RESET ROLE; SELECT age_case(:o2); SELECT shipping_shortfall_debts_due();
SELECT t('B11 disputed inside the dispute time: never added to Amounts Owed while under dispute', debt_for(:o2) = 0 AND seller_debt_balance(:seller) = 0);
SELECT ship(:o3, 'b3', 300); SELECT age_case(:o3); SELECT shipping_shortfall_debts_due();
SELECT t('B12 a $2.20 shortfall is owed after the dispute time', debt_for(:o3) = 220 AND seller_debt_balance(:seller) = 220);
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-000000000051';
SELECT dispute_shipping_shortfall(:o3, 'The carrier re-weighed it wrongly; my scale photo shows 3 oz.');
RESET ROLE;
SELECT (recover_seller_debt(:seller, 1000, NULL, 'k3')->>'recovered_cents')::int AS r \gset
SELECT t('B13 the seller disputes before anything was recovered: the amount leaves Amounts Owed at once and cannot be recovered',
  debt_for(:o3) = 0 AND seller_debt_balance(:seller) = 0 AND ev(:o3, 'reduced') = 220 AND :r = 0);
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-0000000000aa';
SELECT admin_decide_shipping_shortfall(:o3, 100, 'carrier_integration_error', 'Part of the difference came from our carrier connection. PullBid Live pays $1.00; $1.20 remains yours.');
RESET ROLE;
SELECT t('B14 a reviewer decides PullBid Live pays $1.00: only the seller''s $1.20 is owed, at once, with no second waiting time',
  debt_for(:o3) = 120 AND seller_debt_balance(:seller) = 120 AND ev(:o3, 'posted') = 340);

-- ===== Label refunds and cancellations =====
SELECT ship(:o4, 'b4', 200); SELECT age_case(:o4); SELECT shipping_shortfall_debts_due();
SELECT record_label_refund('b4', 'rf4', 'SUCCESS'); SELECT record_label_refund('b4', 'rf4', 'SUCCESS');
SELECT t('B15 the carrier refunds the label before anything was recovered: the amount is removed from Amounts Owed',
  debt_for(:o4) = 0 AND ev(:o4, 'posted') = 120 AND ev(:o4, 'reduced') = 120 AND seller_debt_balance(:seller) = 120);
SELECT ship(:o5, 'b5', 200); SELECT age_case(:o5); SELECT shipping_shortfall_debts_due();
SELECT (recover_seller_debt(:seller, 10000, NULL, 'k5')->>'recovered_cents')::int AS r \gset
SELECT t('B16 two orders owed ($1.20 + $1.20) are recovered oldest first from one release', :r = 240
  AND (SELECT recovered_cents = 120 FROM shipping_shortfall_cases WHERE order_id = :o3) AND (SELECT recovered_cents = 120 FROM shipping_shortfall_cases WHERE order_id = :o5));
SELECT record_label_refund('b5', 'rf5', 'SUCCESS'); SELECT shipping_shortfall_debts_due(); SELECT shipping_shortfall_debts_due();
SELECT t('B17 the carrier refunds a label AFTER recovery and the seller owes nothing else: the $1.20 becomes a credit for the next earnings, once, with no review needed',
  ev(:o5, 'returned_credit') = 120 AND ev(:o5, 'returned_offset') = 0 AND ev(:o5, 'return_due') = 0
  AND (SELECT count(*) = 1 AND sum(amount_cents) = 120 AND sum(used_cents) = 0 FROM seller_earnings_credits WHERE seller_id = :seller AND order_id = :o5)
  AND (SELECT recovered_cents = 0 FROM shipping_shortfall_cases WHERE order_id = :o5)
  AND (SELECT count(*) = 0 FROM financial_integrity_alerts WHERE kind = 'shipping_recovery_return_due' AND order_id = :o5)
  AND (SELECT bool_and(amount_cents > 0 AND recovered_cents <= amount_cents) FROM seller_debts));
SELECT t('B31 the seller is told it will be added to their next earnings', EXISTS (SELECT 1 FROM notifications WHERE user_id = :seller AND body LIKE '%$1.20 was returned to you. It will be added to your next earnings.%'));
SELECT (r->>'payable_cents')::int AS pay, (r->>'credit_cents')::int AS credit, (r->>'recovered_cents')::int AS rec FROM recover_seller_debt(:seller, 500, NULL, 'k5b') r \gset
SELECT t('B32 the next release of $5.00 pays $6.20: the earnings plus the $1.20 credit', :pay = 620 AND :credit = 120 AND :rec = 0
  AND (SELECT sum(used_cents) = 120 FROM seller_earnings_credits WHERE seller_id = :seller));
SELECT (r->>'payable_cents')::int AS pay, (r->>'credit_cents')::int AS credit FROM recover_seller_debt(:seller, 500, NULL, 'k5b') r \gset
SELECT (r->>'payable_cents')::int AS pay2, (r->>'credit_cents')::int AS credit2 FROM recover_seller_debt(:seller, 500, NULL, 'k5c') r \gset
SELECT t('B33 the same release replayed answers $6.20 again without using the credit twice; a later release pays only its own $5.00',
  :pay = 620 AND :credit = 120 AND :pay2 = 500 AND :credit2 = 0 AND (SELECT count(*) = 1 AND sum(amount_cents) = 120 FROM seller_earnings_credit_uses WHERE seller_id = :seller));
-- The seller owes $0.50 for another confirmed shipping difference (order 27) when a second label (order 1, $1.20 already recovered) is refunded.
\set x27 '''20000000-0000-4000-8000-000000000027'''
SELECT mk(27, :seller); SELECT ship(:x27, 'b27', 130); SELECT age_case(:x27); SELECT shipping_shortfall_debts_due();
SELECT record_label_refund('b1', 'rf1', 'SUCCESS'); SELECT shipping_shortfall_debts_due(); SELECT shipping_shortfall_debts_due(); SELECT sync_shipping_shortfall_case(:o1, 'production');
SELECT t('B34 a return when the seller owes another confirmed shipping amount: $0.50 first clears that, the other $0.70 becomes a credit',
  ev(:o1, 'returned_offset') = 50 AND ev(:o1, 'returned_credit') = 70 AND seller_debt_balance(:seller) = 0
  AND (SELECT recovered_cents = 50 AND amount_cents = 50 FROM seller_debts WHERE order_id = :x27) AND (SELECT recovered_cents = 50 FROM shipping_shortfall_cases WHERE order_id = :x27)
  AND (SELECT sum(amount_cents - used_cents) = 70 FROM seller_earnings_credits WHERE seller_id = :seller)
  AND (SELECT recovered_cents = 0 FROM shipping_shortfall_cases WHERE order_id = :o1));
SELECT t('B35 repeated scheduled runs and re-checks never return it twice',
  (SELECT count(*) = 2 FROM seller_earnings_credits WHERE seller_id = :seller) AND ev(:o1, 'returned_offset') + ev(:o1, 'returned_credit') = 120
  AND EXISTS (SELECT 1 FROM notifications WHERE user_id = :seller AND body LIKE '%$1.20 was returned to you: $0.50 reduced other shipping amounts you owe and $0.70 will be added to your next earnings.%'));
SELECT (r->>'credit_cents')::int AS credit FROM recover_seller_debt(:other, 1000, NULL, 'k-other') r \gset
SELECT t('B36 another seller''s release never receives this seller''s credit', :credit = 0 AND (SELECT sum(amount_cents - used_cents) = 70 FROM seller_earnings_credits WHERE seller_id = :seller));
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-000000000051';
SELECT t('B37 a seller reads their own credits and cannot change them or run the credit step',
  (SELECT count(*) = 2 AND bool_and(seller_id = auth.uid()) FROM seller_earnings_credits)
  AND denied($$UPDATE seller_earnings_credits SET amount_cents = 99999$$, 'permission denied') AND denied($$INSERT INTO seller_earnings_credits(seller_id, amount_cents, reason, reference) VALUES (auth.uid(), 99999, 'x', 'x')$$, 'permission denied')
  AND denied($$SELECT seller_earnings_credits_apply(auth.uid(), NULL, 'mine')$$, 'permission denied'));
SET test.uid = '00000000-0000-4000-8000-000000000071';
SELECT t('B38 another member reads no credits', (SELECT count(*) = 0 FROM seller_earnings_credits) AND (SELECT count(*) = 0 FROM seller_earnings_credit_uses));
RESET ROLE;
SELECT t('B39 the record of a credit being paid is permanent', denied($$UPDATE seller_earnings_credit_uses SET amount_cents = 1$$, 'permanent') AND denied($$DELETE FROM seller_earnings_credit_uses$$, 'permanent'));

-- ===== Only the responsible seller, only real labels, nothing else touched =====
SELECT ship(:o10, 'b10', 200); SELECT age_case(:o10); SELECT shipping_shortfall_debts_due();
SELECT seller_debt_balance(:other) AS before_other, seller_debt_balance(:seller) AS before_seller \gset
SELECT (recover_seller_debt(:seller, 5000, NULL, 'k6')->>'recovered_cents')::int AS r \gset
SELECT t('B18 another seller''s shortfall is owed by that seller only; this seller''s earnings are never used for it',
  :before_other = 120 AND :before_seller = 0 AND :r = 0 AND seller_debt_balance(:other) = 120);
SELECT ship(:o6, 'b6', 200, 'test'); SELECT age_case(:o6); SELECT shipping_shortfall_debts_due();
SELECT (shipping_shortfall_sync_debt(:o6, 'test')->>'off')::boolean AS r \gset
SELECT t('B19 a test label never becomes an amount owed where recovery is set for real labels',
  (SELECT count(*) = 1 FROM shipping_shortfall_cases WHERE order_id = :o6 AND environment = 'test') AND debt_for(:o6) = 0 AND :'r'::boolean);
SELECT ledger_fingerprint() AS fp, (SELECT md5(string_agg(o::text, '|' ORDER BY id)) FROM orders o) AS ofp \gset
SELECT ship(:o7, 'b7', 200);
SELECT ledger_fingerprint() AS fp2 \gset
SELECT age_case(:o7); SELECT shipping_shortfall_debts_due(); SELECT recover_seller_debt(:seller, 120, NULL, 'k7');
SELECT t('B20 adding and recovering a shortfall writes nothing to PullBid Live revenue, tax or reserve records and changes no buyer amount',
  ledger_fingerprint() = :'fp2' AND :'fp' = :'fp2'
  AND (SELECT bool_and(amount = 5.80 AND shipping_amount = 0.80 AND refunded_amount IS NULL) FROM orders WHERE id IN (:o1, :o3, :o5, :o7)));

-- ===== Permissions =====
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-000000000051';
SELECT t('B21 a signed-in seller cannot run the posting, the scheduled step or the recovery record',
  denied($$SELECT shipping_shortfall_sync_debt('20000000-0000-4000-8000-000000000015', 'production')$$, 'permission denied')
  AND denied($$SELECT shipping_shortfall_debts_due()$$, 'permission denied')
  AND denied($$SELECT shipping_shortfall_debt_recovered(gen_random_uuid(), 1, 'x')$$, 'permission denied'));
SELECT t('B22 a seller cannot change the settings or the records, and cannot read the settings',
  denied($$UPDATE shipping_recovery_settings SET enabled = false$$, 'permission denied')
  AND denied($$INSERT INTO shipping_shortfall_debt_events(order_id, environment, seller_id, kind, amount_cents, reference) VALUES (gen_random_uuid(), 'production', gen_random_uuid(), 'posted', 1, 'x')$$, 'permission denied')
  AND (SELECT count(*) = 0 FROM shipping_recovery_settings));
SELECT t('B23 a seller reads only their own shipping recovery records', (SELECT count(*) > 0 AND bool_and(seller_id = auth.uid()) FROM shipping_shortfall_debt_events));
SET test.uid = '00000000-0000-4000-8000-000000000071';
SELECT t('B24 another member reads none of them', (SELECT count(*) = 0 FROM shipping_shortfall_debt_events));
RESET ROLE; SET ROLE anon;
SELECT t('B25 a visitor can read or run nothing', denied($$SELECT count(*) FROM shipping_shortfall_debt_events$$, 'permission denied') AND denied($$SELECT shipping_shortfall_debts_due()$$, 'permission denied'));
RESET ROLE;
SELECT t('B26 recovery records are permanent', denied($$UPDATE shipping_shortfall_debt_events SET amount_cents = 1$$, 'permanent') AND denied($$DELETE FROM shipping_shortfall_debt_events$$, 'permanent'));

-- ===== Switches =====
UPDATE pickup_protection_settings SET enabled = false;
SELECT ship(:o8, 'b8', 200); SELECT age_case(:o8);
SELECT (shipping_shortfall_debts_due()->>'off')::boolean AS r \gset
SELECT t('B27 while the seller debt programme is off nothing is added', :'r'::boolean AND debt_for(:o8) = 0);
UPDATE pickup_protection_settings SET enabled = true;
SELECT (shipping_shortfall_debts_due()->>'posted_cents')::int AS r \gset
SELECT shipping_shortfall_debts_due();
SELECT t('B28 switched back on: the waiting amount is added once', :r = 120 AND debt_for(:o8) = 120);
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-0000000000aa';
SELECT set_shipping_recovery_settings(true, 0);
RESET ROLE;
SELECT ship(:o9, 'b9', 200);
SELECT t('B29 with the dispute time set to none, the amount is owed as soon as the package ships', debt_for(:o9) = 120);
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-0000000000aa';
SELECT set_shipping_recovery_settings(true, 72);
RESET ROLE;

-- ===== Amounts held during the dispute time: kept back, never deducted until it ends or a reviewer decides =====
\set h1 '''20000000-0000-4000-8000-000000000028'''
\set h2 '''20000000-0000-4000-8000-000000000029'''
\set h3 '''20000000-0000-4000-8000-000000000030'''
\set h4 '''20000000-0000-4000-8000-000000000031'''
\set h5 '''20000000-0000-4000-8000-000000000032'''
SELECT recover_seller_debt(:seller, seller_debt_balance(:seller), NULL, 'h-clear');
SELECT mk(28, :seller); SELECT ship(:h1, 'b28', 200);
SELECT (r->>'recovered_cents')::int AS rec, (r->>'held_cents')::int AS held, (r->>'payable_cents')::int AS pay FROM recover_seller_debt(:seller, 100, NULL, 'h-k1') r \gset
SELECT t('H1 inside the dispute time a $1.00 release keeps back $1.00 of the $1.20 difference: held, not deducted, nothing in Amounts Owed',
  :rec = 0 AND :held = 100 AND :pay = 0 AND held_for(:h1) = 100 AND debt_for(:h1) = 0 AND ev(:h1, 'held') = 100 AND seller_debt_balance(:seller) = 0
  AND (SELECT recovered_cents = 0 FROM shipping_shortfall_cases WHERE order_id = :h1));
SELECT t('H2 the seller is told it is held, not deducted', EXISTS (SELECT 1 FROM notifications WHERE user_id = :seller AND body LIKE '$1.00 of your earnings is being held%It is not a deduction yet%'));
SELECT (r->>'held_cents')::int AS held, (r->>'payable_cents')::int AS pay FROM recover_seller_debt(:seller, 100, NULL, 'h-k1') r \gset
SELECT t('H3 the same release replayed answers the same and holds nothing more', :held = 100 AND :pay = 0 AND (SELECT count(*) = 1 FROM seller_shipping_holds WHERE order_id = :h1));
SELECT (r->>'held_cents')::int AS held, (r->>'payable_cents')::int AS pay FROM recover_seller_debt(:seller, 500, NULL, 'h-k2') r \gset
SELECT t('H4 the next release of $5.00 keeps back only the remaining $0.20; $4.80 is paid', :held = 20 AND :pay = 480 AND held_for(:h1) = 120);
SELECT (r->>'held_cents')::int AS held, (r->>'payable_cents')::int AS pay FROM recover_seller_debt(:seller, 500, NULL, 'h-k2b') r \gset
SELECT t('H5 once the whole difference is held, later releases are paid in full', :held = 0 AND :pay = 500);
SELECT age_case(:h1); SELECT shipping_shortfall_debts_due(); SELECT shipping_shortfall_debts_due();
SELECT (r->>'recovered_cents')::int AS rec, (r->>'held_cents')::int AS held, (r->>'payable_cents')::int AS pay FROM recover_seller_debt(:seller, 500, NULL, 'h-k3') r \gset
SELECT t('H6 the dispute time ends undisputed: the held $1.20 settles the amount once; it is never taken a second time',
  debt_for(:h1) = 120 AND (SELECT sum(recovered_cents) = 120 FROM seller_debts WHERE order_id = :h1) AND (SELECT recovered_cents = 120 FROM shipping_shortfall_cases WHERE order_id = :h1)
  AND held_for(:h1) = 0 AND ev(:h1, 'hold_applied') = 120 AND ev(:h1, 'recovered') = 120 AND ev(:h1, 'hold_released') = 0 AND seller_debt_balance(:seller) = 0
  AND :rec = 0 AND :held = 0 AND :pay = 500);
SELECT mk(29, :seller); SELECT ship(:h2, 'b29', 200);
SELECT (r->>'held_cents')::int AS held FROM recover_seller_debt(:seller, 500, NULL, 'h-k4') r \gset
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-000000000051';
SELECT dispute_shipping_shortfall(:h2, 'My package weight was entered correctly; please review.');
RESET ROLE; SELECT age_case(:h2); SELECT shipping_shortfall_debts_due();
SELECT t('H7 the seller disputes: the $1.20 stays held and nothing is deducted or owed while it is reviewed, even after the dispute time',
  :held = 120 AND held_for(:h2) = 120 AND debt_for(:h2) = 0 AND ev(:h2, 'hold_applied') = 0 AND ev(:h2, 'hold_released') = 0 AND (SELECT recovered_cents = 0 FROM shipping_shortfall_cases WHERE order_id = :h2));
SELECT mk(33, :seller); SELECT ship('20000000-0000-4000-8000-000000000033', 'b33', 200);
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-000000000051';
SELECT dispute_shipping_shortfall('20000000-0000-4000-8000-000000000033', 'Disputed before any earnings were released.');
RESET ROLE;
SELECT (r->>'held_cents')::int AS held, (r->>'payable_cents')::int AS pay FROM recover_seller_debt(:seller, 500, NULL, 'h-k4b') r \gset
SELECT t('H8 nothing new is held for an amount that is already disputed', :held = 0 AND :pay = 500 AND held_for('20000000-0000-4000-8000-000000000033') = 0);
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-0000000000aa';
SELECT admin_decide_shipping_shortfall(:h2, 100, 'carrier_integration_error', 'Part of the difference came from our carrier connection. PullBid Live pays $1.00; $0.20 remains yours.');
SELECT admin_decide_shipping_shortfall('20000000-0000-4000-8000-000000000033', 120, 'carrier_integration_error', 'The whole difference came from our carrier connection. PullBid Live pays it.');
RESET ROLE;
SELECT (r->>'credit_cents')::int AS credit, (r->>'payable_cents')::int AS pay FROM recover_seller_debt(:seller, 500, NULL, 'h-k5') r \gset
SELECT t('H9 a reviewer decides PullBid Live pays $1.00: the held amount settles the seller''s $0.20 and the other $1.00 returns with the next earnings',
  debt_for(:h2) = 20 AND (SELECT sum(recovered_cents) = 20 FROM seller_debts WHERE order_id = :h2) AND held_for(:h2) = 0 AND ev(:h2, 'hold_applied') = 20 AND ev(:h2, 'hold_released') = 100
  AND :credit = 100 AND :pay = 600 AND seller_debt_balance(:seller) = 0
  AND EXISTS (SELECT 1 FROM notifications WHERE user_id = :seller AND body LIKE '$1.00 that was held for a shipping cost difference is not owed and was released%'));
SELECT mk(30, :seller); SELECT ship(:h3, 'b30', 200);
SELECT (r->>'held_cents')::int AS held FROM recover_seller_debt(:seller, 100, NULL, 'h-k6') r \gset
SELECT record_label_refund('b30', 'rf30', 'SUCCESS'); SELECT shipping_shortfall_debts_due(); SELECT shipping_shortfall_debts_due();
SELECT t('H10 the carrier refunds the label inside the dispute time: the held $1.00 is released in full, once, and nothing is owed',
  :held = 100 AND held_for(:h3) = 0 AND ev(:h3, 'hold_released') = 100 AND debt_for(:h3) = 0
  AND (SELECT count(*) = 1 AND sum(amount_cents) = 100 FROM seller_earnings_credits WHERE order_id = :h3));
SELECT mk(31, :other); SELECT ship(:h4, 'b31', 200);
SELECT (r->>'held_cents')::int AS held, (r->>'credit_cents')::int AS credit, (r->>'payable_cents')::int AS pay FROM recover_seller_debt(:seller, 500, NULL, 'h-k7') r \gset
SELECT (r->>'recovered_cents')::int AS orec, (r->>'held_cents')::int AS oheld, (r->>'payable_cents')::int AS opay FROM recover_seller_debt(:other, 500, NULL, 'h-k8') r \gset
SELECT t('H11 another seller''s difference is held only from that seller: amounts already owed are taken first, then only the $1.20 is kept back',
  :held = 0 AND :credit = 100 AND :pay = 600 AND :orec = 120 AND :oheld = 120 AND :opay = 260 AND held_for(:h4) = 120
  AND (SELECT bool_and(seller_id = :other) FROM seller_shipping_holds WHERE order_id = :h4));
SELECT age_case(:h4); SELECT shipping_shortfall_debts_due();
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-000000000051';
SELECT t('H12 a seller reads only their own held amounts and can neither change them nor run the hold step',
  (SELECT count(*) > 0 AND bool_and(seller_id = auth.uid()) FROM seller_shipping_holds)
  AND denied($$UPDATE seller_shipping_holds SET released_cents = amount_cents$$, 'permission denied') AND denied($$DELETE FROM seller_shipping_holds$$, 'permission denied')
  AND denied($$SELECT shipping_shortfall_hold_take(auth.uid(), 100, NULL, 'mine')$$, 'permission denied'));
SET test.uid = '00000000-0000-4000-8000-000000000071';
SELECT t('H13 another member reads no held amounts', (SELECT count(*) = 0 FROM seller_shipping_holds));
RESET ROLE; SET ROLE anon;
SELECT t('H14 a visitor can read nothing', denied($$SELECT count(*) FROM seller_shipping_holds$$, 'permission denied'));
RESET ROLE;
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-0000000000aa';
SELECT set_shipping_recovery_settings(false, 72);
RESET ROLE;
SELECT mk(32, :seller); SELECT ship(:h5, 'b32', 200);
SELECT (r->>'held_cents')::int AS held, (r->>'payable_cents')::int AS pay FROM recover_seller_debt(:seller, 500, NULL, 'h-k9') r \gset
SELECT t('H15 while recovery is switched off nothing is held', :held = 0 AND :pay = 500 AND held_for(:h5) = 0);
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-0000000000aa';
SELECT set_shipping_recovery_settings(true, 72);
RESET ROLE;
SELECT age_case(:h5); SELECT shipping_shortfall_debts_due(); SELECT recover_seller_debt(:seller, 120, NULL, 'h-k10');
-- A return never touches other kinds of amounts owed (Owner's rule): the seller owes a $0.50 commission when order 28's label is refunded.
SELECT seller_debt_add(:seller, 'commission', 50, NULL, NULL, 'rehearsal-other-debt', 'Another amount owed');
SELECT record_label_refund('b28', 'rf28', 'SUCCESS'); SELECT shipping_shortfall_debts_due(); SELECT shipping_shortfall_debts_due();
SELECT t('H16 a returned shipping amount never reduces another kind of amount owed: the whole $1.20 goes back to earnings and the $0.50 stays owed',
  ev(:h1, 'returned_offset') = 0 AND ev(:h1, 'returned_credit') = 120 AND seller_debt_balance(:seller) = 50
  AND (SELECT recovered_cents = 0 AND amount_cents = 50 FROM seller_debts WHERE idempotency_key = 'rehearsal-other-debt'));
SELECT recover_seller_debt(:seller, 50, NULL, 'h-k11');
SELECT t('B30 totals agree: owed = added - taken back, settled on the cases = recovered in the ledger less what was returned, and returns = offsets + credits, and every credit is a return or a released hold',
  (SELECT COALESCE(sum(amount_cents),0) FROM seller_debts WHERE kind = 'shipping_adjustment') = (SELECT COALESCE(sum(CASE kind WHEN 'posted' THEN amount_cents WHEN 'reduced' THEN -amount_cents ELSE 0 END),0) FROM shipping_shortfall_debt_events)
  AND (SELECT COALESCE(sum(recovered_cents),0) FROM seller_debts WHERE kind = 'shipping_adjustment') - (SELECT COALESCE(sum(amount_cents),0) FROM shipping_shortfall_debt_events WHERE kind IN ('returned_offset','returned_credit')) = (SELECT COALESCE(sum(recovered_cents),0) FROM shipping_shortfall_cases WHERE environment = 'production')
  AND (SELECT COALESCE(sum(recovered_cents),0) FROM seller_debts WHERE kind = 'shipping_adjustment') = (SELECT COALESCE(sum(amount_cents),0) FROM shipping_shortfall_debt_events WHERE kind = 'recovered')
  AND (SELECT COALESCE(sum(amount_cents),0) FROM seller_earnings_credits) = (SELECT COALESCE(sum(amount_cents),0) FROM shipping_shortfall_debt_events WHERE kind IN ('returned_credit','hold_released'))
  AND (SELECT COALESCE(sum(amount_cents),0) = COALESCE(sum(applied_cents + released_cents),0) FROM seller_shipping_holds)
  AND (SELECT COALESCE(sum(amount_cents),0) FROM seller_shipping_holds) = (SELECT COALESCE(sum(amount_cents),0) FROM shipping_shortfall_debt_events WHERE kind = 'held')
  AND (SELECT COALESCE(sum(applied_cents),0) FROM seller_shipping_holds) = (SELECT COALESCE(sum(amount_cents),0) FROM shipping_shortfall_debt_events WHERE kind = 'hold_applied'));
