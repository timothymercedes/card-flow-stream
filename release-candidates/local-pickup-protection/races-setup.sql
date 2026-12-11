-- Runs in the same session as scenarios.sql (so its helpers exist). Prepares records for races.sh; people 40 (seller) and 41 (buyer) are new.
UPDATE pickup_protection_settings SET enabled = true;
INSERT INTO profiles(id) VALUES (pg_temp.u(40)),(pg_temp.u(41)); UPDATE profiles SET id_status='approved' WHERE id IN (pg_temp.u(40),pg_temp.u(41));
SELECT pg_temp.ready(pg_temp.u(950), pg_temp.u(40), pg_temp.u(41), 8000);   -- accepted, code issued: simultaneous completion
SELECT pg_temp.ready(pg_temp.u(951), pg_temp.u(40), pg_temp.u(41), 3000);   -- both arrived: simultaneous Accept / renewal
SELECT pg_temp.later(pg_temp.u(950), 1); SELECT pg_temp.later(pg_temp.u(951), 1);
SELECT pg_temp.arrive(pg_temp.u(950), pg_temp.u(40)); SELECT pg_temp.arrive(pg_temp.u(950), pg_temp.u(41));
SELECT pg_temp.arrive(pg_temp.u(951), pg_temp.u(40)); SELECT pg_temp.arrive(pg_temp.u(951), pg_temp.u(41));
SELECT pickup_accept_item(pg_temp.u(950), pg_temp.u(41));
INSERT INTO orders(id,seller_id,buyer_id,amount,payment_status,tracking_number,shipping_status) VALUES (pg_temp.u(952),pg_temp.u(40),pg_temp.u(41),40,'paid',NULL,'pending_shipment'); -- paid, not begun
SELECT pickup_lock_place(pg_temp.u(952), pg_temp.place(pg_temp.u(40)), 350, 'stripe_tax', 'taxcalc_race_952', 'US-NY');
-- penalties: 960 seller owes $5 (as debt), 961 buyer penalty already collected ($12.50 -> $10.00 credit for member 41), 962 $5 to be collected in parts
INSERT INTO pickup_penalties(id, order_id, responsible, responsible_id, affected_id, merchandise_cents, penalty_cents, refund_merchandise_cents, compensation_bps) VALUES
 (pg_temp.u(960), pg_temp.u(9960), 'seller', pg_temp.u(40), pg_temp.u(41), 10000, 500, 10000, 8000),
 (pg_temp.u(961), pg_temp.u(9961), 'buyer', pg_temp.u(30), pg_temp.u(41), 25000, 1250, 24250, 8000),
 (pg_temp.u(962), pg_temp.u(9962), 'buyer', pg_temp.u(30), pg_temp.u(41), 10000, 500, 9700, 8000);
SELECT pickup_penalty_collect(pg_temp.u(961), 1250, 'race-setup');
SELECT seller_debt_add(pg_temp.u(40), 'no_show_penalty', 500, pg_temp.u(9960), pg_temp.u(960), 'race-debt-1');
SELECT seller_debt_add(pg_temp.u(40), 'verification_fee', 500, NULL, NULL, 'race-debt-2');
INSERT INTO profiles(id) VALUES (pg_temp.u(42)),(pg_temp.u(43));
SELECT pg_temp.delivered(pg_temp.u(42), pg_temp.u(43), 3);   -- $30.00 available at the new-seller tier
SELECT seller_debt_add(pg_temp.u(42), 'commission', 2500, NULL, NULL, 'race-debt-42');
CREATE TABLE race_base AS SELECT (SELECT available_cents FROM compensation_balance(pg_temp.u(41))) avail, seller_debt_balance(pg_temp.u(40)) debt,
  (SELECT coalesce(sum(amount_cents),0) FROM verification_fund_ledger) fund, (SELECT code FROM order_pickup_handoffs WHERE order_id=pg_temp.u(950)) code;
DO $$ BEGIN IF (SELECT avail <> 1000 OR debt <> 1000 OR code IS NULL FROM race_base) THEN RAISE EXCEPTION 'FAIL: race setup is not as expected'; END IF; RAISE NOTICE 'PASS: race setup ready (wallet $10.00, seller debt $10.00, one pickup ready to complete)'; END $$;
