-- Invented people only. Seeded without firing rules; every STEP below runs with the real rules on.
\set s '''00000000-0000-0000-0000-000000000005'''
\set b '''00000000-0000-0000-0000-000000000006'''
\set b2 '''00000000-0000-0000-0000-000000000008'''
\set adm '''00000000-0000-0000-0000-000000000009'''
\set s2 '''00000000-0000-0000-0000-000000000007'''
CREATE FUNCTION pg_temp.as_user(_u text) RETURNS void LANGUAGE sql AS $$ SELECT set_config('request.jwt.claims', json_build_object('role','authenticated','sub',_u)::text, false) $$;
CREATE FUNCTION pg_temp.step(_name text, _sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE got text; BEGIN
  BEGIN EXECUTE _sql INTO got; EXCEPTION WHEN OTHERS THEN got := 'ERROR: ' || SQLERRM; END;
  RETURN 'STEP ' || _name || ' -> ' || coalesce(got, 'null');
END $$;
SET session_replication_role = replica;
INSERT INTO public.profiles(id, username) VALUES (:s,'seller'),(:b,'buyer'),(:b2,'buyer2'),(:adm,'admin'),(:s2,'seller2');
INSERT INTO auth.users(id) SELECT id FROM public.profiles;
INSERT INTO public.user_roles(user_id, role) VALUES (:adm,'admin');
INSERT INTO public.orders(id,buyer_id,seller_id,title,amount,shipping_amount,status,payment_status,commission_amount,seller_payout_amount,platform_fee_cents,tax_cents,buyer_processing_fee_cents,insurance_fee_cents,final_charged_total_cents,ship_name,ship_address,ship_city,ship_state,ship_zip,ship_country) VALUES
 ('00000000-0000-0000-0000-000000000101',:b,:s,'Marketplace item one',53,3,'pending','awaiting_payment',2.5,47.5,0,424,196,0,5920,'Buyer','1 Main St','Buffalo','NY','14201','US'),
 ('00000000-0000-0000-0000-000000000102',:b,:s,'Marketplace item two',20,0,'pending','awaiting_payment',1,19,0,0,90,0,2090,'Buyer','1 Main St','Buffalo','NY','14201','US'),
 ('00000000-0000-0000-0000-000000000103',:b,:s,'Marketplace item three',10,0,'pending','awaiting_payment',0.5,9.5,0,0,60,0,1060,'Buyer','1 Main St','Buffalo','NY','14201','US');
UPDATE public.orders SET tax_jurisdiction='US-NY', tax_provider='state_table', tax_country='US', tax_state='NY' WHERE id='00000000-0000-0000-0000-000000000101';
INSERT INTO public.live_streams(id,seller_id,title,status,mode,stream_type,current_item,snipe_price,min_bid_increment,shipping_price,round_number,ends_at) VALUES
 ('00000000-0000-0000-0000-000000000201',:s,'Show one','live','auction','auction','Card A',25,1,3,1,now()+interval '10 minutes'),
 ('00000000-0000-0000-0000-000000000202',:s2,'Show two','live','auction','auction','Card B',NULL,1,3,1,now()+interval '10 minutes');
SET session_replication_role = origin;

-- Marketplace checkout settlement (the signed payment notice path)
SELECT pg_temp.step('marketplace payment', $$SELECT fulfill_marketplace_payment_atomic('evt_1','payment_intent.succeeded','pi_1','ch_1',ARRAY['00000000-0000-0000-0000-000000000101','00000000-0000-0000-0000-000000000102']::uuid[],'00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000005',8010)$$);
SELECT pg_temp.step('marketplace payment replay', $$SELECT fulfill_marketplace_payment_atomic('evt_1','payment_intent.succeeded','pi_1','ch_1',ARRAY['00000000-0000-0000-0000-000000000101','00000000-0000-0000-0000-000000000102']::uuid[],'00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000005',8010)$$);
SELECT pg_temp.step('marketplace second notice same payment', $$SELECT fulfill_marketplace_payment_atomic('evt_2','payment_intent.succeeded','pi_1','ch_1',ARRAY['00000000-0000-0000-0000-000000000101','00000000-0000-0000-0000-000000000102']::uuid[],'00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000005',8010)$$);
SELECT pg_temp.step('marketplace wrong amount', $$SELECT fulfill_marketplace_payment_atomic('evt_3','payment_intent.succeeded','pi_3','ch_3',ARRAY['00000000-0000-0000-0000-000000000103']::uuid[],'00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000005',999)$$);
SELECT pg_temp.step('marketplace wrong buyer', $$SELECT fulfill_marketplace_payment_atomic('evt_4','payment_intent.succeeded','pi_4','ch_4',ARRAY['00000000-0000-0000-0000-000000000103']::uuid[],'00000000-0000-0000-0000-000000000008','00000000-0000-0000-0000-000000000005',1060)$$);
SELECT pg_temp.step('marketplace third order paid', $$SELECT fulfill_marketplace_payment_atomic('evt_5','payment_intent.succeeded','pi_5','ch_5',ARRAY['00000000-0000-0000-0000-000000000103']::uuid[],'00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000005',1060)$$);
SELECT pg_temp.step('ledger after marketplace', $$SELECT string_agg(kind::text||':'||amount_cents, ',' ORDER BY kind::text, amount_cents) FROM platform_revenue$$);
SELECT pg_temp.step('weekly commission', $$SELECT allocate_seller_weekly_commission('00000000-0000-0000-0000-000000000101','00000000-0000-0000-0000-000000000005',5000)::text$$);
-- shipping, delivery and seller earnings
SELECT pg_temp.step('ship order', $$UPDATE orders SET status='shipped', tracking_number='9400100000000000000000', carrier='usps', shipping_status='in_transit', shipped_at=now() WHERE id='00000000-0000-0000-0000-000000000101' RETURNING status||'/'||shipping_status::text$$);
SELECT pg_temp.step('carrier delivery', $$UPDATE orders SET status='delivered', shipping_status='delivered', carrier_delivered_at=now(), delivered_at=now() WHERE id='00000000-0000-0000-0000-000000000101' RETURNING status||'/'||(payout_eligible_at IS NOT NULL)::text||'/'||coalesce(payout_hold_reason,'-')$$);
SELECT pg_temp.step('payout block reason', $$SELECT coalesce(order_payout_block_reason('00000000-0000-0000-0000-000000000101'),'none')$$);
SELECT pg_temp.step('release pct', $$SELECT seller_release_pct('00000000-0000-0000-0000-000000000005')::text$$);
SELECT pg_temp.step('release funds', $$SELECT release_order_funds('00000000-0000-0000-0000-000000000101','regression')::text$$);
SELECT pg_temp.step('payout breakdown', $$SELECT seller_payout_breakdown('00000000-0000-0000-0000-000000000005')::text$$);
SELECT pg_temp.step('withdrawal request too large', $$INSERT INTO payout_requests(user_id, amount_cents) VALUES ('00000000-0000-0000-0000-000000000005', 99999999) RETURNING status$$);
SELECT pg_temp.step('withdrawal request', $$INSERT INTO payout_requests(user_id, amount_cents) VALUES ('00000000-0000-0000-0000-000000000005', 100) RETURNING status$$);
SELECT pg_temp.step('refund order two', $$UPDATE orders SET payment_status='refunded', status='cancelled' WHERE id='00000000-0000-0000-0000-000000000102' RETURNING payment_status||'/'||coalesce(seller_payout_amount::text,'-')$$);
SELECT pg_temp.step('server marks third order delivered', $$UPDATE orders SET status='delivered' WHERE id='00000000-0000-0000-0000-000000000103' RETURNING status$$);
-- Live Auction: instant win, bidding, round close, payment
SELECT pg_temp.as_user('00000000-0000-0000-0000-000000000005');
SELECT pg_temp.step('seller cannot buy own show', $$SELECT buy_live_auction_now('00000000-0000-0000-0000-000000000201')$$);
SELECT pg_temp.as_user('00000000-0000-0000-0000-000000000008');
SELECT pg_temp.step('live buy now', $$SELECT buy_live_auction_now('00000000-0000-0000-0000-000000000201')$$);
SELECT pg_temp.step('live buy now replay', $$SELECT buy_live_auction_now('00000000-0000-0000-0000-000000000201')$$);
SELECT pg_temp.step('unpaid winner cannot bid elsewhere', $$SELECT place_live_bid('00000000-0000-0000-0000-000000000202',5)::text$$);
SELECT pg_temp.as_user('00000000-0000-0000-0000-000000000006');
SELECT pg_temp.step('second buyer refused on finished round', $$SELECT buy_live_auction_now('00000000-0000-0000-0000-000000000201')$$);
SELECT pg_temp.step('live bid', $$SELECT place_live_bid('00000000-0000-0000-0000-000000000202',5)::text$$);
SELECT pg_temp.step('live bid too low', $$SELECT place_live_bid('00000000-0000-0000-0000-000000000202',5)::text$$);
SELECT pg_temp.step('live higher bid', $$SELECT place_live_bid('00000000-0000-0000-0000-000000000202',9)::text$$);
SELECT pg_temp.step('round cannot close early', $$SELECT finalize_auction_round('00000000-0000-0000-0000-000000000202')$$);
SET session_replication_role = replica; UPDATE live_streams SET ends_at = now() - interval '1 second' WHERE id='00000000-0000-0000-0000-000000000202'; SET session_replication_role = origin;
SELECT pg_temp.as_user('00000000-0000-0000-0000-000000000007');
SELECT pg_temp.step('live round closes', $$SELECT finalize_auction_round('00000000-0000-0000-0000-000000000202')$$);
SELECT pg_temp.step('live round close replay', $$SELECT finalize_auction_round('00000000-0000-0000-0000-000000000202')$$);
SELECT pg_temp.step('live orders', $$SELECT string_agg(amount||'/'||shipping_amount||'/'||status||'/'||payment_status||'/'||auction_round, ',' ORDER BY amount) FROM orders WHERE stream_id IS NOT NULL$$);
SELECT pg_temp.as_user('');
SELECT pg_temp.step('live order paid', $$UPDATE orders SET payment_status='paid', paid_at=now(), stripe_payment_intent_id='pi_live_1', commission_amount=round((amount-shipping_amount)*0.05,2), seller_payout_amount=(amount-shipping_amount)-round((amount-shipping_amount)*0.05,2) WHERE stream_id='00000000-0000-0000-0000-000000000201' RETURNING payment_status||'/'||commission_amount$$);
SELECT pg_temp.step('live revenue entry', $$SELECT (log_platform_revenue('marketplace_commission'::platform_revenue_kind, 140, '00000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000008', NULL, 'pi_live_1','ch_live_1','evt_live_1') IS NOT NULL)::text$$);
SELECT pg_temp.step('live revenue entry replay', $$SELECT (log_platform_revenue('marketplace_commission'::platform_revenue_kind, 140, '00000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000008', NULL, 'pi_live_1','ch_live_1','evt_live_1') IS NOT NULL)::text$$);
SELECT pg_temp.step('ledger at the end', $$SELECT string_agg(kind::text||':'||amount_cents, ',' ORDER BY kind::text, amount_cents) FROM platform_revenue$$);
SELECT pg_temp.step('order states at the end', $$SELECT string_agg(title||'='||status||'/'||payment_status, ',' ORDER BY title, amount) FROM orders$$);
