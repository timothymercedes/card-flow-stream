-- Seller shipping-shortfall responsibility. Runs after scenarios.sql on the same throwaway database.
\set s15 '''20000000-0000-4000-8000-000000000015'''
\set s16 '''20000000-0000-4000-8000-000000000016'''
\set s17 '''20000000-0000-4000-8000-000000000017'''
\set s18 '''20000000-0000-4000-8000-000000000018'''
\set s19 '''20000000-0000-4000-8000-000000000019'''
\set s20 '''20000000-0000-4000-8000-000000000020'''
\set s21 '''20000000-0000-4000-8000-000000000021'''
\set s22 '''20000000-0000-4000-8000-000000000022'''
\set s23 '''20000000-0000-4000-8000-000000000023'''
\set s24 '''20000000-0000-4000-8000-000000000024'''
\set s25 '''20000000-0000-4000-8000-000000000025'''
RESET ROLE;
UPDATE orders SET amount = 5.80, shipping_amount = 0.80, tracking_number = '9400S15', carrier = 'USPS' WHERE id IN (:s15, :s23, :s24, :s25);
UPDATE orders SET seller_id = '00000000-0000-4000-8000-000000000052' WHERE id = :s23;
UPDATE orders SET amount = 34.50, shipping_amount = 4.50 WHERE id = :s16;
UPDATE orders SET amount = 20.00, shipping_amount = 0 WHERE id = :s17;
UPDATE orders SET amount = 22.00, shipping_amount = 2.00 WHERE id = :s18;
DELETE FROM notifications;
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-0000000000aa';
SELECT available_cents AS base, net_earnings_cents AS basenet FROM compute_platform_available() \gset
RESET ROLE; SET ROLE service_role;

-- ===== Seller-caused shortfalls =====
SELECT record_label_purchase(:s15, 's15', 200, 'USPS', 'Ground Advantage', 'production');
SELECT t('S1 your example: single card charged $0.80, label $2.00 -> nothing assigned before the package ships', NOT EXISTS (SELECT 1 FROM shipping_shortfall_cases WHERE order_id = :s15));
UPDATE orders SET shipping_status = 'shipped', shipped_at = now() WHERE id = :s15;
SELECT t('S2 once shipped the $1.20 difference is the seller''s responsibility', (SELECT state = 'seller_responsible' AND shortfall_cents = 120 AND origin = 'label_purchase' FROM shipping_shortfall_cases WHERE order_id = :s15));
SELECT t('S3 it is not a PullBid Live expense and not PullBid Live revenue (no ledger entry)', posted(:s15) = 0 AND entries(:s15) = 0);
SELECT t('S4 the seller is told once, with the amount', (SELECT count(*) = 1 FROM notifications WHERE user_id = '00000000-0000-4000-8000-000000000051' AND body LIKE '%$1.20%'));
SELECT record_label_purchase(:s15, 's15', 200, 'USPS', 'Ground Advantage', 'production');
UPDATE orders SET shipping_status = 'in_transit' WHERE id = :s15;
UPDATE orders SET shipping_status = 'delivered' WHERE id = :s15;
SELECT reconcile_order_shipping_margin(:s15, 'again');
SELECT t('S5 duplicate label events, later scans and re-checks: still one case, one record, one notice', (SELECT count(*) = 1 FROM shipping_shortfall_events WHERE order_id = :s15)
  AND (SELECT count(*) = 1 FROM notifications) AND (SELECT shortfall_cents = 120 FROM shipping_shortfall_cases WHERE order_id = :s15));
SELECT t('S6 supporting details are kept: original quote, final charge, shipping charged, tracking',
  (SELECT evidence->>'shipping_charged_cents' = '80' AND evidence->>'final_label_charge_cents' = '200' AND evidence->>'tracking_number' = '9400S15'
     AND evidence->'labels'->0->>'original_quote_cents' = '200' FROM shipping_shortfall_cases WHERE order_id = :s15));
SELECT record_label_purchase(:s16, 's16', 725, 'USPS', 'Priority', 'production');
UPDATE orders SET shipping_status = 'shipped', shipped_at = now() WHERE id = :s16;
SELECT t('S7 bulk card lot charged $4.50, label $7.25 (seller packed more) -> $2.75 seller', (SELECT state = 'seller_responsible' AND shortfall_cents = 275 FROM shipping_shortfall_cases WHERE order_id = :s16) AND posted(:s16) = 0);
SELECT record_label_purchase(:s17, 's17', 450, 'USPS', 'Ground Advantage', 'production');
UPDATE orders SET shipping_status = 'shipped', shipped_at = now() WHERE id = :s17;
SELECT t('S8 free shipping chosen by the seller, label $4.50 -> $4.50 seller', (SELECT state = 'seller_responsible' AND shortfall_cents = 450 FROM shipping_shortfall_cases WHERE order_id = :s17) AND posted(:s17) = 0);
SELECT record_label_purchase(:s18, 's18', 520, 'USPS', 'Ground Advantage', 'production');
UPDATE orders SET shipping_status = 'shipped', shipped_at = now() WHERE id = :s18;
SELECT t('S9 discounted shipping ($2.00 charged), label $5.20 -> $3.20 seller', (SELECT state = 'seller_responsible' AND shortfall_cents = 320 FROM shipping_shortfall_cases WHERE order_id = :s18) AND posted(:s18) = 0);
SELECT record_label_purchase(:s22, 's22', 500, 'USPS', 'x', 'production');
UPDATE orders SET shipping_status = 'shipped', shipped_at = now() WHERE id = :s22;
SELECT t('S10 a surplus still belongs to PullBid Live ($8.00 - $5.00 = $3.00) and opens no case', posted(:s22) = 300 AND NOT EXISTS (SELECT 1 FROM shipping_shortfall_cases WHERE order_id = :s22));

-- ===== Carrier adjustments are reviewed, never charged automatically =====
SELECT record_label_purchase(:s19, 's19', 750, 'USPS', 'x', 'production');
UPDATE orders SET shipping_status = 'shipped', shipped_at = now() WHERE id = :s19;
SELECT t('S11 label $7.50 on $8.00 shipping: $0.50 PullBid Live revenue', posted(:s19) = 50);
SELECT t('S12 carrier re-weigh adds $3.00 (wrong package weight): recorded', record_label_adjustment('s19', 300, 'adj-s19', NULL, 're-weigh 4oz -> 14oz') = 'recorded');
SELECT t('S13 the $2.50 difference waits for review: revenue removed, nothing assigned to the seller or to PullBid Live', posted(:s19) = 0
  AND (SELECT state = 'under_review' AND origin = 'carrier_adjustment' FROM shipping_shortfall_cases WHERE order_id = :s19)
  AND (SELECT seller_shortfall_cents = 0 AND platform_expense_cents = 0 AND review_cents = 250 FROM order_shipping_position(:s19)));
SELECT t('S14 an amount under review cannot be taken from the seller', denied($$SELECT record_shipping_shortfall_recovery('20000000-0000-4000-8000-000000000019', 1, 'r19')$$, 'Nothing chargeable'));
SELECT t('S15 the same adjustment reported again is ignored', record_label_adjustment('s19', 300, 'adj-s19') = 'duplicate' AND (SELECT shortfall_cents = 250 FROM shipping_shortfall_cases WHERE order_id = :s19)
  AND (SELECT evidence->>'carrier_adjustments_cents' = '300' AND evidence->'labels'->0->>'original_quote_cents' = '750' AND evidence->>'final_label_charge_cents' = '1050' FROM shipping_shortfall_cases WHERE order_id = :s19));
RESET ROLE; SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-0000000000ad';
SELECT t('S16 a reviewer must give the seller a written explanation', denied($$SELECT admin_decide_shipping_shortfall('20000000-0000-4000-8000-000000000019', 0, 'inaccurate_package_information', '')$$, 'explanation'));
SELECT t('S17 reviewer assigns it to the seller (inaccurate package weight)', admin_decide_shipping_shortfall(:s19, 0, 'inaccurate_package_information', 'The carrier weighed the package at 14 oz; the label was bought for 4 oz.', 'private reviewer note') = 'decided');
RESET ROLE; SET ROLE service_role;
SELECT t('S18 after the decision the seller''s share is $2.50 and PullBid Live records no expense', posted(:s19) = 0 AND (SELECT seller_shortfall_cents = 250 AND review_cents = 0 FROM order_shipping_position(:s19)));

-- ===== Disputes and verified PullBid Live errors =====
SELECT record_label_purchase(:s20, 's20', 950, 'USPS', 'x', 'production');
UPDATE orders SET shipping_status = 'shipped', shipped_at = now() WHERE id = :s20;
RESET ROLE; SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-000000000051';
SELECT t('S19 the seller disputes a $1.50 charge', dispute_shipping_shortfall(:s20, 'I entered the right weight; the app quoted the wrong zone.') = 'disputed');
SELECT t('S20 disputing twice changes nothing', dispute_shipping_shortfall(:s20, 'I entered the right weight; the app quoted the wrong zone.') = 'duplicate');
RESET ROLE; SET ROLE service_role;
SELECT t('S21 a disputed amount cannot be taken from the seller', denied($$SELECT record_shipping_shortfall_recovery('20000000-0000-4000-8000-000000000020', 150, 'r20')$$, 'Nothing chargeable') AND posted(:s20) = 0);
RESET ROLE; SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-0000000000aa';
SELECT t('S22 PullBid Live can only pay for a verified PullBid Live error', denied($$SELECT admin_decide_shipping_shortfall('20000000-0000-4000-8000-000000000020', 150, 'seller_selected_shipping', 'Explanation for the seller.')$$, 'verified PullBid Live error'));
SELECT t('S23 PullBid Live cannot be assigned more than the shortfall', denied($$SELECT admin_decide_shipping_shortfall('20000000-0000-4000-8000-000000000020', 151, 'platform_calculation_error', 'Explanation for the seller.')$$, 'between 0'));
SELECT t('S24 verified calculation error: PullBid Live pays the $1.50', admin_decide_shipping_shortfall(:s20, 150, 'platform_calculation_error', 'Our shipping calculation used the wrong zone. You owe nothing.') = 'decided');
RESET ROLE; SET ROLE service_role;
SELECT t('S25 that $1.50 is a PullBid Live shipping expense and the seller owes nothing', posted(:s20) = -150
  AND (SELECT meta->>'classification' = 'expense' FROM platform_revenue WHERE order_id = :s20 AND kind = 'shipping_margin')
  AND (SELECT seller_shortfall_cents = 0 AND platform_expense_cents = 150 FROM order_shipping_position(:s20)));
SELECT record_label_purchase(:s21, 's21', 1000, 'UPS', 'x', 'production');
UPDATE orders SET shipping_status = 'shipped', shipped_at = now() WHERE id = :s21;
RESET ROLE; SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-0000000000aa';
SELECT t('S26 a $2.00 shortfall can be split: $0.80 PullBid Live (carrier integration), $1.20 seller', admin_decide_shipping_shortfall(:s21, 80, 'carrier_integration_error', 'Part of the difference came from a carrier rate error on our side.') = 'decided');
RESET ROLE; SET ROLE service_role;
SELECT t('S27 split recorded: expense -80, seller share 120', posted(:s21) = -80 AND (SELECT seller_shortfall_cents = 120 FROM order_shipping_position(:s21)));

-- ===== Settlement records (nothing calls these yet): exact, partial, never twice =====
SELECT t('S28 partial settlement of $0.70 is recorded', record_shipping_shortfall_recovery(:s21, 70, 'k1') = 'recorded');
SELECT t('S29 the same settlement reported again is ignored', record_shipping_shortfall_recovery(:s21, 70, 'k1') = 'duplicate' AND (SELECT recovered_cents = 70 FROM shipping_shortfall_cases WHERE order_id = :s21));
SELECT t('S30 more than the remaining $0.50 is refused', denied($$SELECT record_shipping_shortfall_recovery('20000000-0000-4000-8000-000000000021', 51, 'k2')$$, 'Nothing chargeable'));
SELECT record_shipping_shortfall_recovery(:s21, 50, 'k2');
SELECT t('S31 the remaining $0.50 settles the case exactly', (SELECT recovered_cents = 120 FROM shipping_shortfall_cases WHERE order_id = :s21));
SELECT record_label_adjustment('s19', 100, 'adj-s19b');
SELECT t('S32 a later carrier adjustment on a decided case sends it back to review; nothing new is chargeable', (SELECT state = 'under_review' AND shortfall_cents = 350 FROM shipping_shortfall_cases WHERE order_id = :s19)
  AND (SELECT seller_shortfall_cents = 0 AND review_cents = 350 FROM order_shipping_position(:s19)));

-- ===== Label refunds, other sellers, test mode =====
SELECT record_label_purchase(:s25, 's25', 200, 'USPS', 'x', 'production');
UPDATE orders SET shipping_status = 'shipped', shipped_at = now() WHERE id = :s25;
SELECT record_label_refund('s25', 'rf25', 'SUCCESS');
SELECT record_label_refund('s25', 'rf25', 'SUCCESS');
SELECT t('S33 the carrier refunds the label: the seller''s $1.20 case is cleared, once', (SELECT state = 'cleared' AND shortfall_cents = 0 FROM shipping_shortfall_cases WHERE order_id = :s25)
  AND (SELECT count(*) = 2 FROM shipping_shortfall_events WHERE order_id = :s25));
SELECT record_label_purchase(:s23, 's23', 200, 'USPS', 'x', 'production');
UPDATE orders SET shipping_status = 'shipped', shipped_at = now() WHERE id = :s23;
SELECT record_label_purchase(:s24, 's24', 200, 'USPS', 'x', 'test');
UPDATE orders SET shipping_status = 'shipped', shipped_at = now() WHERE id = :s24;
SELECT t('S34 a test-mode label opens a test case only: no ledger entry, no notice, not counted against the balance', posted(:s24) = 0
  AND (SELECT environment = 'test' AND shortfall_cents = 120 FROM shipping_shortfall_cases WHERE order_id = :s24)
  AND NOT EXISTS (SELECT 1 FROM shipping_shortfall_events e JOIN notifications n ON n.created_at >= e.created_at WHERE e.order_id = :s24 AND n.body LIKE '%' || 'S24' || '%'));
SELECT shipping_shortfall_outstanding_cents() AS outstanding \gset
-- new since the baseline: ledger s19 0, s20 -150, s21 -80, s22 +300, s25 +80 = +150
-- owed or under review:    s15 120 + s16 275 + s17 450 + s18 320 + s19 350 + s23 120 = 1635
RESET ROLE; SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-0000000000aa';
SELECT t('S35 withdrawable balance: revenue +150, minus 1635 of label money owed by sellers or under review',
  net_earnings_cents = :basenet + 150 AND available_cents = GREATEST(:base + 150 - 1635, 0)) FROM compute_platform_available();
SELECT t('S36 Owner Finance keeps five separate figures and they agree with the cases',
  (SELECT sum(seller_shortfall_cents) = 1655 AND sum(under_review_cents) = 1750 AND sum(expense_cents) = 230 AND sum(shortfall_settled_cents) = 120
      AND sum(shortfall_outstanding_cents) = :outstanding AND sum(net_cents) = (SELECT sum(amount_cents) FROM platform_revenue WHERE kind = 'shipping_margin')
   FROM admin_shipping_revenue_summary() WHERE environment = 'production'));
SELECT t('S37 the test-mode case is reported on the test line only', (SELECT seller_shortfall_cents = 120 FROM admin_shipping_revenue_summary() WHERE environment = 'test' AND division = 'marketplace'));

-- ===== Who can see and do what =====
SET test.uid = '00000000-0000-4000-8000-000000000051';
SELECT t('SP1 a seller sees the charges against their own account with the amounts that explain them',
  (SELECT shortfall_cents = 120 AND your_share_cents = 120 AND buyer_shipping_cents = 80 AND label_charge_cents = 200 AND can_dispute FROM my_shipping_shortfalls() WHERE order_id = :s15));
SELECT t('SP2 the seller sees the written explanation of a reviewed charge', (SELECT explanation LIKE 'The carrier weighed%' AND reason_code = 'inaccurate_package_information' FROM my_shipping_shortfalls() WHERE order_id = :s19));
SELECT t('SP3 the seller never sees private review notes or another seller''s case',
  (SELECT bool_and(to_jsonb(m)::text NOT LIKE '%private reviewer note%') AND count(*) FILTER (WHERE order_id = :s23) = 0 FROM my_shipping_shortfalls() m));
SELECT t('SP4 orders where PullBid Live kept a surplus are not listed (the margin stays private)', NOT EXISTS (SELECT 1 FROM my_shipping_shortfalls() WHERE order_id IN (:s22, '20000000-0000-4000-8000-000000000001')));
SELECT t('SP5 the seller cannot read the case or history tables directly', (SELECT count(*) FROM shipping_shortfall_cases) + (SELECT count(*) FROM shipping_shortfall_events) = 0);
SELECT t('SP6 the seller cannot decide a case, record a settlement or re-open one',
  denied($$SELECT admin_decide_shipping_shortfall('20000000-0000-4000-8000-000000000015', 120, 'platform_software_error', 'I should not pay this.')$$, 'owner or admin')
  AND denied($$SELECT record_shipping_shortfall_recovery('20000000-0000-4000-8000-000000000015', 1, 'x')$$, 'permission denied')
  AND denied($$SELECT sync_shipping_shortfall_case('20000000-0000-4000-8000-000000000015', 'production')$$, 'permission denied'));
SELECT t('SP7 a settled or decided charge cannot be disputed through this path again', denied($$SELECT dispute_shipping_shortfall('20000000-0000-4000-8000-000000000021', 'I want to dispute this again please.')$$, 'cannot be disputed'));
SET test.uid = '00000000-0000-4000-8000-000000000052';
SELECT t('SP8 another seller cannot dispute or even detect this seller''s case', denied($$SELECT dispute_shipping_shortfall('20000000-0000-4000-8000-000000000015', 'This is not my order at all.')$$, 'not found')
  AND (SELECT count(*) = 1 FROM my_shipping_shortfalls()));
SET test.uid = '00000000-0000-4000-8000-000000000061';
SELECT t('SP9 the buyer sees no shortfall information', (SELECT count(*) FROM my_shipping_shortfalls()) = 0 AND (SELECT count(*) FROM shipping_shortfall_cases) = 0);
RESET ROLE; SET ROLE anon;
SELECT t('SP10 a signed-out visitor cannot use any of it', denied($$SELECT * FROM my_shipping_shortfalls()$$, 'permission denied') AND denied($$SELECT * FROM shipping_shortfall_cases$$, 'permission denied')
  AND denied($$SELECT dispute_shipping_shortfall('20000000-0000-4000-8000-000000000015', 'visitor trying to dispute')$$, 'permission denied'));
RESET ROLE; SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-0000000000ad';
SELECT t('SP11 an admin reviewer sees the case, the supporting details and the private notes, but cannot edit rows directly',
  (SELECT review_notes = 'private reviewer note' AND evidence ? 'labels' FROM shipping_shortfall_cases WHERE order_id = :s19)
  AND denied($$UPDATE shipping_shortfall_cases SET shortfall_cents = 0$$, 'permission denied'));
RESET ROLE;
SELECT t('SP12 shortfall history is append-only even for the server', denied($$UPDATE shipping_shortfall_events SET amount_cents = 0$$, 'append-only'));
SELECT t('SP13 every seller notice states an amount and none mentions PullBid Live''s margin', (SELECT count(*) > 0 AND bool_and(body LIKE '%$%' AND body NOT ILIKE '%margin%') FROM notifications));
