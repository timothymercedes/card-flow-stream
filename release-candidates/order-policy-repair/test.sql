SET ROLE authenticated;
SELECT set_config('test.role','authenticated',false),set_config('test.uid','00000000-0000-4000-8000-000000000002',false);
SELECT check_case('seller legitimate save', $$WITH pgrst_source AS (SELECT 'packed'::text AS description) UPDATE orders SET description=pgrst_source.description FROM pgrst_source WHERE orders.id='00000000-0000-4000-8000-000000000010' RETURNING orders.id$$, 'changed');
RESET ROLE;
-- Remaining cases exercise the proposed rules only. The SQL baseline does not reproduce the live REST refusal.
DO $$ BEGIN IF current_setting('test.phase')<>'after' THEN RETURN; END IF; END $$;
\if :{?after}
SET ROLE authenticated;
SELECT set_config('test.role','authenticated',false),set_config('test.uid','00000000-0000-4000-8000-000000000002',false);
SELECT check_case('seller tracking and shipping save', $$UPDATE orders SET status='shipped',tracking_number='9400111206213391123498',carrier='USPS',shipped_at=now() WHERE id='00000000-0000-4000-8000-000000000010'$$,'changed');
SELECT check_case('seller cannot change price', $$UPDATE orders SET amount=1 WHERE id='00000000-0000-4000-8000-000000000010'$$,'Financial and identity');
SELECT check_case('seller cannot change buyer', $$UPDATE orders SET buyer_id='00000000-0000-4000-8000-000000000002' WHERE id='00000000-0000-4000-8000-000000000010'$$,'Financial and identity');
SELECT check_case('seller cannot change commission', $$UPDATE orders SET commission_amount=0 WHERE id='00000000-0000-4000-8000-000000000010'$$,'Financial and identity');
SELECT check_case('seller cannot change paid amount', $$UPDATE orders SET seller_payout_amount=10 WHERE id='00000000-0000-4000-8000-000000000010'$$,'Financial and identity');
SELECT check_case('seller cannot change payment status', $$UPDATE orders SET payment_status='refunded' WHERE id='00000000-0000-4000-8000-000000000010'$$,'cannot be modified');
SELECT check_case('seller cannot fabricate refund', $$UPDATE orders SET refunded_amount=10 WHERE id='00000000-0000-4000-8000-000000000010'$$,'Delivery and refund');
SELECT check_case('seller cannot mark delivered', $$UPDATE orders SET status='delivered' WHERE id='00000000-0000-4000-8000-000000000010'$$,'Delivered and refunded');
SELECT check_case('seller cannot set carrier delivery', $$UPDATE orders SET carrier_delivered_at=now() WHERE id='00000000-0000-4000-8000-000000000010'$$,'Payout fields');
SELECT check_case('seller cannot release held money', $$UPDATE orders SET payout_held=true WHERE id='00000000-0000-4000-8000-000000000010'$$,'Payout fields');
SELECT check_case('seller cannot mark payout sent', $$UPDATE orders SET payout_paid_amount_cents=1000 WHERE id='00000000-0000-4000-8000-000000000010'$$,'Payout fields');
SELECT check_case('seller cannot set eligibility', $$UPDATE orders SET payout_eligible_at=now() WHERE id='00000000-0000-4000-8000-000000000010'$$,'Payout fields');
SELECT check_case('seller cannot change payment reference', $$UPDATE orders SET stripe_charge_id='ch_fake' WHERE id='00000000-0000-4000-8000-000000000010'$$,'Financial and identity');
SELECT check_case('seller cannot change shipping snapshot', $$UPDATE orders SET shipping_settings_snapshot='{}' WHERE id='00000000-0000-4000-8000-000000000010'$$,'shipping settings recorded');
SELECT check_case('seller cannot redirect buyer address', $$UPDATE orders SET ship_address='2 Other St' WHERE id='00000000-0000-4000-8000-000000000010'$$,'Sellers cannot modify');
SELECT set_config('test.uid','00000000-0000-4000-8000-000000000001',false);
SELECT check_case('buyer can update unpaid address', $$UPDATE orders SET ship_address='3 Correct St' WHERE id='00000000-0000-4000-8000-000000000011'$$,'changed');
SELECT check_case('buyer cannot update paid address directly', $$UPDATE orders SET ship_address='3 Correct St' WHERE id='00000000-0000-4000-8000-000000000010'$$,'Shipping address is locked');
SELECT check_case('buyer cannot change price', $$UPDATE orders SET amount=1 WHERE id='00000000-0000-4000-8000-000000000011'$$,'Financial and identity');
SELECT check_case('buyer cannot mark unpaid purchase paid', $$UPDATE orders SET payment_status='paid' WHERE id='00000000-0000-4000-8000-000000000011'$$,'cannot be modified');
SELECT check_case('buyer cannot change tracking', $$UPDATE orders SET tracking_number='fake' WHERE id='00000000-0000-4000-8000-000000000010'$$,'Buyers cannot modify');
SELECT set_config('test.uid','00000000-0000-4000-8000-000000000099',false);
SELECT check_case('unrelated member cannot update order', $$UPDATE orders SET description='poisoned' WHERE id='00000000-0000-4000-8000-000000000010'$$,'hidden');
RESET ROLE;
\endif
