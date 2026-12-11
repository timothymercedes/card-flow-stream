-- Shipping Reserve scenarios. Throwaway database only; runs after the shortfall recovery scenarios, on their records.
\set seller '''00000000-0000-4000-8000-000000000051'''
\set owner '''00000000-0000-4000-8000-0000000000aa'''
\set s1 '''20000000-0000-4000-8000-000000000040'''
\set s2 '''20000000-0000-4000-8000-000000000041'''
\set s3 '''20000000-0000-4000-8000-000000000042'''
\set s4 '''20000000-0000-4000-8000-000000000043'''
\set s5 '''20000000-0000-4000-8000-000000000044'''
\set s6 '''20000000-0000-4000-8000-000000000045'''
\set s7 '''20000000-0000-4000-8000-000000000046'''
RESET ROLE;
INSERT INTO user_roles(user_id, role) VALUES ('00000000-0000-4000-8000-0000000000ad', 'admin');
CREATE FUNCTION pos(_k text) RETURNS bigint LANGUAGE plpgsql AS $$ DECLARE r bigint; BEGIN
  PERFORM set_config('test.uid', '00000000-0000-4000-8000-0000000000aa', true); r := (admin_shipping_reserve_position()->>_k)::bigint; RETURN r; END $$;
CREATE FUNCTION mk8(_n int) RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO orders (id, buyer_id, seller_id, listing_id, amount, shipping_amount, payment_status)
  VALUES (('20000000-0000-4000-8000-0000000000' || lpad(_n::text, 2, '0'))::uuid, '00000000-0000-4000-8000-000000000061', '00000000-0000-4000-8000-000000000051', '10000000-0000-4000-8000-000000000001', 13.00, 8.00, 'paid') RETURNING id $$;
SELECT set_config('test.uid', '00000000-0000-4000-8000-0000000000aa', false);

SELECT t('R1 as installed, withdrawals are off and existing payouts belong to the general balance',
  (SELECT NOT withdrawals_enabled FROM shipping_reserve_settings) AND (SELECT count(*) = 0 FROM platform_payouts WHERE fund <> 'general')
  AND denied($$SELECT request_shipping_reserve_withdrawal(1, 'platform_bank')$$, 'not switched on'));
SELECT t('R2 one line per order and label kind, each traced to its order, seller and carrier',
  (SELECT count(*) FROM admin_shipping_reserve_entries()) = (SELECT count(*) FROM (SELECT DISTINCT order_id, environment FROM shipping_label_costs) x)
  AND (SELECT bool_and(e.seller_id = o.seller_id AND e.carriers IS NOT NULL AND e.label_count >= 1) FROM admin_shipping_reserve_entries() e JOIN orders o ON o.id = e.order_id));
SELECT t('R3 every line proves itself: collected - label cost + recovered = earned - label money still out + not yet recognised',
  (SELECT count(*) >= 10 AND bool_and(collected_cents - label_cost_cents + recovered_cents = earned_cents - outstanding_cents + unrecognised_cents) FROM admin_shipping_reserve_entries()));
SELECT t('R4 the lines add up to the existing Owner Finance shipping report, figure by figure',
  (SELECT sum(collected_cents)::text || '/' || sum(label_cost_cents) || '/' || sum(GREATEST(earned_cents, 0)) || '/' || sum(GREATEST(-earned_cents, 0)) || '/' || sum(pending_cents) || '/' || sum(seller_shortfall_cents) || '/' || sum(review_cents) || '/' || sum(recovered_cents) || '/' || sum(outstanding_cents) FROM admin_shipping_reserve_entries())
  = (SELECT sum(shipping_collected_cents)::text || '/' || sum(label_cost_cents) || '/' || sum(margin_cents) || '/' || sum(expense_cents) || '/' || sum(pending_cents) || '/' || sum(seller_shortfall_cents) || '/' || sum(under_review_cents) || '/' || sum(shortfall_settled_cents) || '/' || sum(shortfall_outstanding_cents) FROM admin_shipping_revenue_summary()));
SELECT t('R5 the earnings ledger agrees with the rules, and with the real-label lines',
  pos('earned_cents') = pos('expected_cents') AND pos('earned_cents') = (SELECT sum(earned_cents) FROM admin_shipping_reserve_entries() WHERE environment = 'production'));
SELECT t('R6 while PullBid Live is out of pocket on labels, nothing is available to withdraw', pos('net_cents') < 0 AND pos('available_cents') = 0);

-- ===== What changes the reserve, one step at a time =====
SELECT pos('net_cents') AS n0, pos('earned_cents') AS e0, pos('on_hold_cents') AS h0, pos('outstanding_cents') AS o0, ledger_fingerprint() AS fp0 \gset
SELECT mk8(40); SELECT ship(:s1, 'r40', 500);
SELECT t('R7 a shipped order with $8.00 collected and a $5.00 label adds $3.00 of surplus, once', pos('earned_cents') = :e0 + 300 AND pos('net_cents') = :n0 + 300
  AND (SELECT earned_cents = 300 AND collected_cents = 800 AND label_cost_cents = 500 AND outstanding_cents = 0 FROM admin_shipping_reserve_entries() WHERE order_id = :s1));
SELECT reconcile_order_shipping_margin(:s1, 'again'); SELECT sync_shipping_shortfall_case(:s1, 'production');
SELECT t('R8 re-checking the same order never counts its surplus twice', pos('earned_cents') = :e0 + 300 AND (SELECT count(*) = 1 FROM admin_shipping_reserve_entries() WHERE order_id = :s1));
SELECT mk8(41); SELECT record_label_purchase(:s2, 'r41', 500, 'UPS', 'Ground', 'production');
SELECT t('R9 a label bought for a package that has not shipped is pending, not earned and not available', pos('earned_cents') = :e0 + 300 AND pos('net_cents') = :n0 + 300
  AND (SELECT pending_cents = 300 AND earned_cents = 0 AND unrecognised_cents = 300 AND NOT shipped FROM admin_shipping_reserve_entries() WHERE order_id = :s2));
SELECT mk8(42); SELECT ship(:s3, 'r42', 500); INSERT INTO disputes(order_id, status) VALUES (:s3, 'open');
SELECT t('R10 surplus on an order with an open dispute is earned but on hold: it cannot be withdrawn', pos('earned_cents') = :e0 + 600 AND pos('on_hold_cents') = :h0 + 300 AND pos('net_cents') = :n0 + 300
  AND (SELECT on_hold FROM admin_shipping_reserve_entries() WHERE order_id = :s3));
SELECT mk(43, :seller); SELECT ship(:s4, 'r43', 200, 'test');
SELECT t('R11 a test label is listed apart and never enters the balance', pos('earned_cents') = :e0 + 600 AND pos('net_cents') = :n0 + 300 AND pos('outstanding_cents') = :o0
  AND (SELECT count(*) = 1 AND bool_and(environment = 'test') FROM admin_shipping_reserve_entries() WHERE order_id = :s4));
SELECT mk(44, :seller); SELECT ship(:s5, 'r44', 200);
SELECT t('R12 a $1.20 shortfall is label money still out: a receivable, not funds', pos('earned_cents') = :e0 + 600 AND pos('outstanding_cents') = :o0 + 120 AND pos('net_cents') = :n0 + 180
  AND (SELECT outstanding_cents = 120 AND seller_shortfall_cents = 120 AND earned_cents = 0 FROM admin_shipping_reserve_entries() WHERE order_id = :s5));
SELECT recover_seller_debt(:seller, 500, NULL, 'r-k1');
SELECT t('R13 an amount held from the seller during the dispute time is the seller''s money: the balance does not move',
  pos('seller_holds_cents') = 120 AND pos('net_cents') = :n0 + 180 AND pos('outstanding_cents') = :o0 + 120 AND (SELECT held_cents = 120 AND recovered_cents = 0 FROM admin_shipping_reserve_entries() WHERE order_id = :s5));
SELECT ledger_fingerprint() AS fp1 \gset
SELECT age_case(:s5); SELECT shipping_shortfall_debts_due();
SELECT t('R14 the confirmed recovery repays the label: label money still out falls by $1.20 and NOTHING is added to earnings',
  pos('earned_cents') = :e0 + 600 AND pos('outstanding_cents') = :o0 AND pos('net_cents') = :n0 + 300 AND pos('seller_holds_cents') = 0 AND ledger_fingerprint() = :'fp1'
  AND (SELECT recovered_cents = 120 AND outstanding_cents = 0 AND earned_cents = 0 FROM admin_shipping_reserve_entries() WHERE order_id = :s5));
SELECT record_label_refund('r44', 'rf44', 'SUCCESS'); SELECT shipping_shortfall_debts_due();
SELECT t('R15 a correction (the carrier refunds that label after recovery) is shown on its order, owed back to the seller, and never available',
  (SELECT returned_cents = 120 AND recovered_cents = 0 FROM admin_shipping_reserve_entries() WHERE order_id = :s5) AND pos('seller_credits_cents') >= 120
  AND pos('net_cents') = :n0 + 380 AND pos('earned_cents') = :e0 + 680);  -- the refunded label leaves that order's own $0.80 of collected shipping as surplus
SELECT t('R16 after every step each line still proves itself and the ledger still agrees with the rules',
  (SELECT bool_and(collected_cents - label_cost_cents + recovered_cents = earned_cents - outstanding_cents + unrecognised_cents) FROM admin_shipping_reserve_entries())
  AND pos('earned_cents') = pos('expected_cents'));
SELECT t('R17 a date range lists only labels bought inside it',
  (SELECT count(*) = 0 FROM admin_shipping_reserve_entries(now() + interval '1 day', NULL)) AND (SELECT count(*) >= 10 FROM admin_shipping_reserve_entries(now() - interval '1 day', now() + interval '1 day')));

-- ===== Withdrawals: Owner only, off by default, never above reconciled funds =====
SELECT mk8(45); UPDATE orders SET amount = 105.00, shipping_amount = 100.00 WHERE id = :s6; SELECT ship(:s6, 'r45', 500);
SELECT pos('available_cents') AS a1, pos('net_cents') AS n1, pos('platform_available_cents') AS p1 \gset
SELECT t('R18 with real surplus the available amount is the reconciled balance: earned - on hold - label money still out', :a1 = :n1 AND :a1 > 0 AND :a1 = :n0 + 380 + 9500 AND :p1 = :a1 + 1000);
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-000000000051';
SELECT t('R19 a seller can read or do nothing here', denied($$SELECT * FROM admin_shipping_reserve_entries()$$, 'owner role required') AND denied($$SELECT admin_shipping_reserve_position()$$, 'owner role required')
  AND denied($$SELECT set_shipping_reserve_withdrawals(true)$$, 'owner role required') AND denied($$SELECT request_shipping_reserve_withdrawal(1, 'platform_bank')$$, 'owner role required')
  AND (SELECT count(*) = 0 FROM shipping_reserve_settings) AND denied($$UPDATE shipping_reserve_settings SET withdrawals_enabled = true$$, 'permission denied'));
SET test.uid = '00000000-0000-4000-8000-0000000000ad';
SELECT t('R20 an Admin cannot open the reserve, switch withdrawals on or withdraw', denied($$SELECT * FROM admin_shipping_reserve_entries()$$, 'owner role required') AND denied($$SELECT admin_shipping_reserve_position()$$, 'owner role required')
  AND denied($$SELECT set_shipping_reserve_withdrawals(true)$$, 'owner role required') AND denied($$SELECT request_shipping_reserve_withdrawal(1, 'platform_bank')$$, 'owner role required')
  AND (SELECT count(*) = 0 FROM shipping_reserve_settings));
RESET ROLE; SET ROLE anon;
SELECT t('R21 a visitor can run nothing', denied($$SELECT admin_shipping_reserve_position()$$, 'permission denied') AND denied($$SELECT request_shipping_reserve_withdrawal(1, 'platform_bank')$$, 'permission denied'));
RESET ROLE; SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-0000000000aa';
SELECT t('R22 the Owner is refused while withdrawals are off', denied($$SELECT request_shipping_reserve_withdrawal(100, 'platform_bank')$$, 'not switched on'));
SELECT set_shipping_reserve_withdrawals(true);
SELECT t('R23 the Owner switches withdrawals on; the change is kept', (SELECT withdrawals_enabled FROM shipping_reserve_settings) AND (SELECT count(*) = 1 AND bool_and(changed_by = :owner) FROM shipping_reserve_settings_history));
SELECT t('R24 one cent above the available amount is refused, and so is a wrong destination or amount',
  denied(format($$SELECT request_shipping_reserve_withdrawal(%s, 'platform_bank')$$, :a1 + 1), 'exceeds available reconciled shipping funds')
  AND denied($$SELECT request_shipping_reserve_withdrawal(100, 'somewhere')$$, 'invalid destination') AND denied($$SELECT request_shipping_reserve_withdrawal(0, 'platform_bank')$$, 'invalid amount'));
SELECT (request_shipping_reserve_withdrawal(:a1, 'platform_bank', 'Rehearsal withdrawal')).fund AS f \gset
RESET ROLE;
SELECT t('R25 exactly the available amount is accepted and recorded as a Shipping Reserve withdrawal by the Owner',
  :'f' = 'shipping_reserve' AND (SELECT count(*) = 1 AND bool_and(requested_by = :owner AND status = 'requested' AND amount_cents = :a1) FROM platform_payouts WHERE fund = 'shipping_reserve')
  AND pos('withdrawals_pending_cents') = :a1 AND pos('available_cents') = 0);
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-0000000000aa';
SELECT t('R26 the same money cannot be asked for twice', denied($$SELECT request_shipping_reserve_withdrawal(1, 'platform_bank')$$, 'exceeds available reconciled shipping funds'));
RESET ROLE;  -- the rehearsal base grants the general withdrawal to the database owner only; the caller is still the Owner account
SELECT (request_platform_payout(1000, 'platform_bank', 'Commission')).fund AS f \gset
SELECT t('R27 the general balance still pays out its own $10.00 and not one cent of the shipping money already requested',
  :'f' = 'general' AND denied($$SELECT request_platform_payout(1, 'platform_bank', NULL)$$, 'exceeds available'));
RESET ROLE;
UPDATE platform_payouts SET status = 'completed', completed_at = now() WHERE fund = 'shipping_reserve';
SELECT t('R28 once paid it counts as withdrawn and stays unavailable', pos('withdrawals_completed_cents') = :a1 AND pos('withdrawals_pending_cents') = 0 AND pos('available_cents') = 0);
SELECT mk8(46); SELECT ship(:s7, 'r46', 500);
SELECT t('R29 new surplus of $3.00 becomes available', pos('available_cents') = 300);
SELECT request_platform_payout(300, 'platform_bank', 'General withdrawal');
SELECT t('R30 if that $3.00 leaves through the general balance, the Shipping Reserve no longer offers it', pos('available_cents') = 0 AND pos('platform_available_cents') = 0);
