-- One whole Local Pickup sale on the copy of the live structure, with every live order rule switched on:
-- stock, listing guards, payout consistency, commission records, order numbering and the Vault ownership step (0178).
\set s '''00000000-0000-0000-0000-000000000015'''
\set b '''00000000-0000-0000-0000-000000000016'''
\set b2 '''00000000-0000-0000-0000-000000000017'''
\set l '''00000000-0000-0000-0000-000000000315'''
CREATE FUNCTION pg_temp.step(_name text, _sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE got text; BEGIN
  BEGIN EXECUTE _sql INTO got; EXCEPTION WHEN OTHERS THEN got := 'ERROR: ' || SQLERRM; END;
  RETURN 'STEP ' || _name || ' -> ' || coalesce(got, 'null');
END $$;
CREATE FUNCTION pg_temp.o() RETURNS uuid LANGUAGE sql AS $$ SELECT order_id FROM public.pickup_checkouts WHERE listing_id='00000000-0000-0000-0000-000000000315' ORDER BY created_at LIMIT 1 $$;
SET session_replication_role = replica;
INSERT INTO public.profiles(id, username, id_status) VALUES (:s,'pickupseller','approved'),(:b,'pickupbuyer','approved'),(:b2,'pickupbuyer2','approved');
INSERT INTO auth.users(id) VALUES (:s),(:b),(:b2);
INSERT INTO public.listings(id, seller_id, title, price, quantity, image_url, category, condition) VALUES (:l, :s, 'Pickup regression card', 200, 1, 'https://example.test/card.jpg', 'pokemon', 'NM');
SET session_replication_role = origin;
UPDATE public.pickup_protection_settings SET enabled = true;
SELECT pg_temp.step('pickup place', $$SELECT (pickup_place_save('00000000-0000-0000-0000-000000000015', NULL, 'Shop', '1 Test Plaza', 'Buffalo', 'NY', '14201', 'US', 42.8864, -78.8784, 'Downtown Buffalo, NY') IS NOT NULL)::text$$);
SELECT pg_temp.step('pickup listing', $$SELECT (pickup_listing_set('00000000-0000-0000-0000-000000000015','00000000-0000-0000-0000-000000000315','both',(SELECT id FROM pickup_places LIMIT 1)) IS NOT NULL)::text$$);
SELECT pg_temp.step('pickup open', $$SELECT (pickup_checkout_open('00000000-0000-0000-0000-000000000016','00000000-0000-0000-0000-000000000315',20000,20000,'sandbox','v1_2026',now()) ? 'order_id')::text$$);
SELECT pg_temp.step('pickup unpaid order', $$SELECT payment_status||'/'||status||'/'||(listing_id IS NOT NULL)::text||'/'||(order_number IS NOT NULL)::text FROM orders WHERE id=pg_temp.o()$$);
SELECT pg_temp.step('pickup place and tax', $$SELECT (pickup_lock_place(pg_temp.o(), (SELECT id FROM pickup_places LIMIT 1), 1750, 'stripe_tax', 'taxcalc_reg', 'US-NY') IS NOT NULL)::text$$);
SELECT pg_temp.step('pickup charges', $$SELECT pickup_checkout_set_charges(pg_temp.o(), 1000, 700)::text$$);
SELECT pg_temp.step('pickup price', $$SELECT pickup_checkout_price(pg_temp.o(), '00000000-0000-0000-0000-000000000016')->>'total_cents'$$);
SELECT pg_temp.step('pickup paid', $$SELECT pickup_checkout_paid(pg_temp.o(), 'pi_pickup_reg', 22850, 'usd', 'sandbox')->>'already'$$);
SELECT pg_temp.step('pickup paid replay', $$SELECT pickup_checkout_paid(pg_temp.o(), 'pi_pickup_reg', 22850, 'usd', 'sandbox')->>'already'$$);
SELECT pg_temp.step('pickup order after payment', $$SELECT payment_status||'/'||commission_amount||'/'||seller_payout_amount||'/'||buyer_processing_fee_cents||'/'||final_charged_total_cents FROM orders WHERE id=pg_temp.o()$$);
SELECT pg_temp.step('pickup stock', $$SELECT sold_count||' of '||quantity FROM listings WHERE id='00000000-0000-0000-0000-000000000315'$$);
SELECT pg_temp.step('pickup vault before handover', $$SELECT count(*)||'/'||coalesce(min(a.state),'-')||'/'||coalesce(min(v.visibility),'-')||'/'||coalesce(min(v.name),'-') FROM vault_acquisitions a JOIN vault_cards v ON v.id=a.card_id WHERE a.order_id=pg_temp.o() AND a.buyer_id='00000000-0000-0000-0000-000000000016'$$);
SELECT pg_temp.step('pickup second buyer', $$SELECT pickup_checkout_open('00000000-0000-0000-0000-000000000017','00000000-0000-0000-0000-000000000315',20000,20000,'sandbox','v1_2026',now())::text$$);
SELECT pg_temp.step('pickup appointment', $$SELECT (pickup_answer_appointment(pickup_propose_appointment(pg_temp.o(),'00000000-0000-0000-0000-000000000015',now()+interval '2 days'),'00000000-0000-0000-0000-000000000016',true) IS NOT NULL)::text$$);
SELECT pg_temp.step('pickup live checks', $$SELECT (pickup_record_liveness(pg_temp.o(),'00000000-0000-0000-0000-000000000015','test','s') IS NOT NULL AND pickup_record_liveness(pg_temp.o(),'00000000-0000-0000-0000-000000000016','test','b') IS NOT NULL)::text$$);
UPDATE order_pickup_appointments SET starts_at = now() + interval '5 minutes' WHERE order_id = pg_temp.o() AND status='confirmed';
SELECT pg_temp.step('pickup arrivals', $$SELECT (pickup_check_in(pg_temp.o(),'00000000-0000-0000-0000-000000000015',42.8867,-78.8784,10,now())->>'ok')||'/'||(pickup_check_in(pg_temp.o(),'00000000-0000-0000-0000-000000000016',42.8867,-78.8784,10,now())->>'ok')$$);
SELECT pg_temp.step('pickup accept item', $$SELECT pickup_accept_item(pg_temp.o(),'00000000-0000-0000-0000-000000000016')->>'ok'$$);
SELECT pg_temp.step('pickup handover', $$SELECT confirm_pickup_handoff(pg_temp.o(),'00000000-0000-0000-0000-000000000015',(SELECT code FROM order_pickup_handoffs WHERE order_id=pg_temp.o()))->>'ok'$$);
SELECT pg_temp.step('pickup order after handover', $$SELECT status||'/'||shipping_status::text||'/'||(payout_eligible_at > now() + interval '3 hours 59 minutes')::text||'/'||(payout_paid_at IS NULL)::text FROM orders WHERE id=pg_temp.o()$$);
SELECT pg_temp.step('pickup vault after handover', $$SELECT count(*)||'/'||coalesce(min(a.state),'-')||'/'||(min(v.user_id::text)='00000000-0000-0000-0000-000000000016')::text FROM vault_acquisitions a JOIN vault_cards v ON v.id=a.card_id WHERE a.order_id=pg_temp.o()$$);
SELECT pg_temp.step('pickup revenue ledger untouched by test payment', $$SELECT count(*)::text FROM platform_revenue WHERE order_id=pg_temp.o()$$);
