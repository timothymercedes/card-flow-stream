\set ON_ERROR_STOP 1
-- Each part runs as its own statement, in order, so a later part sees what an earlier part changed.
CREATE FUNCTION pg_temp.check(_name text, _parts text[]) RETURNS void LANGUAGE plpgsql AS $$
DECLARE _p text; _ok boolean;
BEGIN
  FOREACH _p IN ARRAY _parts LOOP
    EXECUTE 'SELECT (' || _p || ')' INTO _ok;
    IF NOT COALESCE(_ok,false) THEN RAISE EXCEPTION 'FAIL: % [%]', _name, left(_p, 160); END IF;
  END LOOP;
  RAISE NOTICE 'PASS: %', _name;
END $$;
CREATE FUNCTION pg_temp.fails(_sql text, _like text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN EXECUTE _sql; RETURN false; EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE _like THEN RETURN true; END IF; RAISE NOTICE 'unexpected refusal: %', SQLERRM; RETURN false; END $$;
CREATE FUNCTION pg_temp.u(_n int) RETURNS uuid LANGUAGE sql AS $$ SELECT ('00000000-0000-0000-0000-' || lpad(_n::text, 12, '0'))::uuid $$;
CREATE FUNCTION pg_temp.code(_o uuid) RETURNS text LANGUAGE sql AS $$ SELECT code FROM order_pickup_handoffs WHERE order_id=_o $$;
CREATE FUNCTION pg_temp.wrong(_o uuid) RETURNS text LANGUAGE sql AS $$ SELECT lpad(((pg_temp.code(_o)::int + 1) % 1000000)::text, 6, '0') $$;
CREATE FUNCTION pg_temp.wallet(_u uuid) RETURNS bigint LANGUAGE sql AS $$ SELECT available_cents FROM compensation_balance(_u) $$;
CREATE FUNCTION pg_temp.appt(_o uuid) RETURNS uuid LANGUAGE sql AS $$ SELECT id FROM order_pickup_appointments WHERE order_id=_o AND status='confirmed' $$;
-- Test stand-in for checkout: fix the seller's saved place (and a tax answer) for the order, then start the protected pickup.
CREATE FUNCTION pg_temp.place(_s uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE _p uuid; BEGIN
  SELECT id INTO _p FROM pickup_places WHERE seller_id=_s AND active ORDER BY created_at LIMIT 1;
  IF _p IS NULL THEN _p := pickup_place_save(_s, NULL, 'Shop', '1 Test Plaza', 'Buffalo', 'NY', '14201', 'US', 42.8864, -78.8784, 'Downtown Buffalo, NY'); END IF;
  RETURN _p;
END $$;
CREATE FUNCTION pg_temp.pb(_o uuid, _m bigint, _f bigint, _v text, _at timestamptz) RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN
  BEGIN PERFORM pickup_lock_place(_o, pg_temp.place((SELECT seller_id FROM orders WHERE id=_o)), round(_m*0.0875)::bigint, 'stripe_tax', 'taxcalc_test_'||_o::text, 'US-NY');
  EXCEPTION WHEN OTHERS THEN NULL; END;
  RETURN pickup_begin(_o,_m,_f,_v,_at);
END $$;
-- people: 1 owner, 2 admin, 10/11/12/13 sellers, 20..24 buyers (24 has no ID check), 30 outsider
-- A paid pickup order with a confirmed appointment five minutes away and both liveness checks done.
CREATE FUNCTION pg_temp.ready(_o uuid, _s uuid, _b uuid, _merch bigint) RETURNS void LANGUAGE plpgsql AS $$
DECLARE _a uuid;
BEGIN
  INSERT INTO orders(id,seller_id,buyer_id,amount,shipping_amount,seller_payout_amount,tracking_number,shipping_status,title)
  VALUES (_o,_s,_b,_merch/100.0,0,_merch/100.0*0.9,NULL,'pending_shipment','Test item');
  PERFORM pg_temp.pb(_o,_merch,pickup_protection_fee_cents(_merch),'v1_2026',now());
  _a := pickup_propose_appointment(_o,_s,now()+interval '2 days',42.8864,-78.8784,'1 Test Plaza, Buffalo NY');
  PERFORM pickup_answer_appointment(_a,_b,true);
  PERFORM pickup_record_liveness(_o,_s,'test','ref-s'); PERFORM pickup_record_liveness(_o,_b,'test','ref-b');
  UPDATE order_pickup_appointments SET starts_at = now()+interval '5 minutes' WHERE id=_a;
END $$;
-- about 110 feet from the meeting place, a fresh and accurate reading
CREATE FUNCTION pg_temp.arrive(_o uuid, _u uuid) RETURNS jsonb LANGUAGE sql AS $$ SELECT pickup_check_in(_o,_u,42.8867,-78.8784,10,now()) $$;
CREATE FUNCTION pg_temp.later(_o uuid, _mins int) RETURNS void LANGUAGE sql AS $$ UPDATE order_pickup_appointments SET starts_at = now() - make_interval(mins => _mins) WHERE order_id=_o AND status='confirmed' $$;

INSERT INTO profiles(id) SELECT pg_temp.u(n) FROM unnest(ARRAY[1,2,10,11,12,13,14,20,21,22,23,24,30]) n ON CONFLICT DO NOTHING;
UPDATE profiles SET id_status='approved' WHERE id <> pg_temp.u(24);
INSERT INTO user_roles VALUES (pg_temp.u(1),'owner'),(pg_temp.u(2),'admin');
-- experienced sellers: five earlier carrier deliveries, so new-seller screening does not apply
INSERT INTO orders(seller_id,buyer_id,carrier_delivered_at,status,created_at,amount,payment_status)
  SELECT pg_temp.u(s), gen_random_uuid(), now()-interval '90 days','delivered',now()-interval '100 days',1,'paid' FROM generate_series(1,5), unnest(ARRAY[10,11]) s;

-- ── Who may touch it
SELECT pg_temp.check('members and visitors cannot run any step', ARRAY[
  $zz$NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND (p.proname LIKE 'pickup\_%' OR p.proname LIKE 'compensation\_%' OR p.proname LIKE 'verification\_fund\_%' OR p.proname LIKE 'seller\_debt\_%'
    OR p.proname IN ('set_pickup_protection_settings','recover_seller_debt','seller_withdrawal_allowed','assess_seller_verification_fee','confirm_pickup_handoff','register_pickup_order'))
    AND (has_function_privilege('authenticated',p.oid,'EXECUTE') OR has_function_privilege('anon',p.oid,'EXECUTE')))$zz$]);
SELECT pg_temp.check('members and visitors cannot read or write any table', ARRAY[
  $zz$NOT EXISTS (SELECT 1 FROM unnest(ARRAY['pickup_protection_settings','compensation_ledger','compensation_reservations',
  'verification_fund_ledger','pickup_penalties','seller_debts','seller_debt_recoveries','seller_verification_fees','pickup_strikes','pickup_suspensions','order_pickup_details',
  'order_pickup_appointments','order_pickup_events','order_pickup_cases','order_pickup_handoffs']) t, unnest(ARRAY['anon','authenticated']) r, unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE']) p
  WHERE has_table_privilege(r, 'public.'||t, p))$zz$]);

-- ── Settings: the Owner's approved values, off until the Owner switches it on
SELECT pg_temp.check('approved values: 2% up to $10, 5% up to $15, 80/20, $5 after $50', ARRAY[
  $zz$(SELECT fee_bps=200 AND fee_cap_cents=1000 AND no_show_bps=500 AND no_show_cap_cents=1500
  AND compensation_bps=8000 AND seller_verification_fee_cents=500 AND seller_verification_threshold_cents=5000 FROM pickup_protection_settings)$zz$]);
SELECT pg_temp.check('approved values: 300 ft, 500 ft, 30 m, 60 s, 15+15 minutes, address 10 minutes, 7/14 days, 12 h, 24 h, 3 strikes, 4 h', ARRAY[
  $zz$(SELECT arrival_radius_ft=300 AND departure_radius_ft=500
  AND max_accuracy_m=30 AND max_reading_age_s=60 AND grace_minutes=15 AND coordination_minutes=15 AND address_release_minutes=10 AND schedule_days=7 AND max_extension_days=14
  AND reschedule_notice_hours=12 AND no_show_response_hours=24 AND rejection_response_hours=48 AND strike_limit=3 AND payout_hours=4 FROM pickup_protection_settings)$zz$]);
INSERT INTO orders(id,seller_id,buyer_id,amount,tracking_number,shipping_status) VALUES (pg_temp.u(900),pg_temp.u(10),pg_temp.u(20),40,NULL,'pending_shipment');
SELECT pg_temp.check('the programme starts switched off', ARRAY[
  $zz$pg_temp.fails($q$SELECT pg_temp.pb(pg_temp.u(900),4000,80,'v1',now())$q$, '%switched off%')$zz$]);
INSERT INTO orders(id,seller_id,buyer_id,amount,tracking_number,shipping_status) VALUES (pg_temp.u(9901),pg_temp.u(30),pg_temp.u(24),40,NULL,'pending_shipment');
SELECT pg_temp.check('while off, seller earnings pass through untouched and withdrawals stay allowed', ARRAY[
  $zz$(SELECT (r->>'payable_cents')::bigint=5000 AND (r->>'recovered_cents')::bigint=0 AND (r->>'off')::boolean FROM recover_seller_debt(pg_temp.u(10),5000,NULL,'off-1') r)$zz$,
  $zz$(SELECT count(*)=0 FROM seller_debt_recoveries)$zz$,
  $zz$seller_withdrawal_allowed(pg_temp.u(10))$zz$]);
SELECT pg_temp.check('while off, no wallet credit is applied to a purchase and no seller fee or debt is created', ARRAY[
  $zz$compensation_reserve(pg_temp.u(20),500,'off-r')=0$zz$,
  $zz$(SELECT count(*)=0 FROM compensation_reservations)$zz$,
  $zz$(SELECT (assess_seller_verification_fee(pg_temp.u(10))->>'off')::boolean)$zz$,
  $zz$(SELECT count(*)=0 FROM seller_verification_fees)$zz$,
  $zz$pg_temp.fails($q$SELECT seller_debt_add(pg_temp.u(10),'commission',100,NULL,NULL,'off-d')$q$, '%switched off%')$zz$,
  $zz$(SELECT count(*)=0 FROM seller_debts)$zz$]);
SELECT pg_temp.check('while off, an unprotected order cannot use the existing-pickup steps', ARRAY[
  $zz$pg_temp.fails($q$SELECT pickup_propose_appointment(pg_temp.u(9901),pg_temp.u(30),now()+interval '1 day')$q$, '%pickup is not open%')$zz$,
  $zz$pg_temp.fails($q$SELECT pickup_answer_appointment(gen_random_uuid(),pg_temp.u(24),true)$q$, '%appointment not found%')$zz$,
  $zz$(pickup_check_in(pg_temp.u(9901),pg_temp.u(24),0,0,5,now())->>'reason')='closed'$zz$,
  $zz$pg_temp.fails($q$SELECT pickup_accept_item(pg_temp.u(9901),pg_temp.u(24))$q$, '%order is not a local pickup%')$zz$,
  $zz$pg_temp.fails($q$SELECT pickup_record_liveness(pg_temp.u(9901),pg_temp.u(30),'x','y')$q$, '%no confirmed appointment%')$zz$,
  $zz$(SELECT count(*)=0 FROM order_pickup_events)$zz$]);
SELECT pg_temp.check('an order outside the protected programme can never be completed with a code alone', ARRAY[
  $zz$(SELECT register_pickup_order(pg_temp.u(9901)) IS NOT NULL)$zz$,
  $zz$(SELECT r->>'reason'='not_ready' AND r->'missing' ? 'not_protected' FROM confirm_pickup_handoff(pg_temp.u(9901),pg_temp.u(30),pg_temp.code(pg_temp.u(9901))) r)$zz$,
  $zz$(SELECT status IS DISTINCT FROM 'delivered' AND buyer_received_at IS NULL FROM orders WHERE id=pg_temp.u(9901))$zz$,
  $zz$(SELECT code IS NULL FROM pickup_handoff_status(pg_temp.u(24), ARRAY[pg_temp.u(9901)]))$zz$]);
SELECT pg_temp.check('an Admin cannot change the settings', ARRAY[
  $zz$pg_temp.fails($q$SELECT set_pickup_protection_settings(pg_temp.u(2),'{"enabled":true}','test')$q$, '%only the Owner%')$zz$]);
SELECT pg_temp.check('the Owner must give a reason', ARRAY[
  $zz$pg_temp.fails($q$SELECT set_pickup_protection_settings(pg_temp.u(1),'{"enabled":true}',' ')$q$, '%reason is required%')$zz$]);
SELECT pg_temp.check('the Owner switches it on and the change is recorded', ARRAY[
  $zz$(SELECT (r->>'enabled')::boolean FROM set_pickup_protection_settings(pg_temp.u(1),'{"enabled":true}','rehearsal') r)$zz$,
  $zz$(SELECT count(*)=1 AND bool_and((before->>'enabled')='false' AND (after->>'enabled')='true' AND (after->>'fee_bps')='200') FROM pickup_protection_settings_history)$zz$]);
SELECT pg_temp.check('the settings history cannot be edited', ARRAY[
  $zz$pg_temp.fails($q$UPDATE pickup_protection_settings_history SET reason='x'$q$, '%permanent%')$zz$]);

-- ── Fee and penalty amounts
SELECT pg_temp.check('protection fee: $40 -> $0.80, $200 -> $4, $500 -> $10, $2,000 -> $10 (cap)', ARRAY[
  $zz$pickup_protection_fee_cents(4000)=80$zz$,
  $zz$pickup_protection_fee_cents(20000)=400$zz$,
  $zz$pickup_protection_fee_cents(50000)=1000$zz$,
  $zz$pickup_protection_fee_cents(200000)=1000$zz$]);
SELECT pg_temp.check('protection fee has no minimum: $0.20 -> $0.00, $1 -> $0.02', ARRAY[
  $zz$pickup_protection_fee_cents(20)=0$zz$,
  $zz$pickup_protection_fee_cents(100)=2$zz$]);
SELECT pg_temp.check('no-show penalty: $200 -> $10, $300 -> $15, $1,000 -> $15 (cap)', ARRAY[
  $zz$pickup_no_show_penalty_cents(20000)=1000$zz$,
  $zz$pickup_no_show_penalty_cents(30000)=1500$zz$,
  $zz$pickup_no_show_penalty_cents(100000)=1500$zz$]);

-- ── Starting a protected pickup
INSERT INTO orders(id,seller_id,buyer_id,amount,tracking_number,shipping_status) VALUES (pg_temp.u(901),pg_temp.u(10),pg_temp.u(24),40,NULL,'pending_shipment');
SELECT pg_temp.check('a buyer without a valid ID check cannot start a pickup', ARRAY[
  $zz$pg_temp.fails($q$SELECT pg_temp.pb(pg_temp.u(901),4000,80,'v1',now())$q$, '%identity verification is required%')$zz$]);
SELECT pg_temp.check('a fee above the approved rate is refused', ARRAY[
  $zz$pg_temp.fails($q$SELECT pg_temp.pb(pg_temp.u(900),4000,81,'v1',now())$q$, '%approved rate%')$zz$]);
SELECT pg_temp.check('the pickup policy must have been accepted', ARRAY[
  $zz$pg_temp.fails($q$SELECT pg_temp.pb(pg_temp.u(900),4000,80,'',now())$q$, '%policy%')$zz$]);
SELECT pg_temp.pb(pg_temp.u(900),4000,80,'v1_2026',now());
SELECT pg_temp.check('starting twice records the fee once', ARRAY[
  $zz$(pg_temp.pb(pg_temp.u(900),4000,80,'v1_2026',now())->>'already')::boolean$zz$,
  $zz$(SELECT count(*)=1 AND sum(amount_cents)=80 FROM verification_fund_ledger WHERE order_id=pg_temp.u(900))$zz$]);
SELECT pg_temp.check('first day limit is 7 days after payment, last possible is 14', ARRAY[
  $zz$(SELECT deadline_at = paid_at + interval '7 days' AND max_deadline_at = paid_at + interval '14 days' FROM order_pickup_details WHERE order_id=pg_temp.u(900))$zz$]);

-- ── Agreeing a time and place
SELECT pg_temp.check('the buyer cannot set the meeting place', ARRAY[
  $zz$pg_temp.fails($q$SELECT pickup_propose_appointment(pg_temp.u(900),pg_temp.u(20),now()+interval '1 day',42.0,-78.0,'x')$q$, '%only the seller%')$zz$]);
SELECT pg_temp.check('the seller cannot move the meeting place away from the one fixed before payment', ARRAY[
  $zz$pg_temp.fails($q$SELECT pickup_propose_appointment(pg_temp.u(900),pg_temp.u(10),now()+interval '1 day',42.9500,-78.7000,'9 Other Road, Amherst NY')$q$, '%fixed when the order was paid%')$zz$]);
SELECT pg_temp.check('an outsider cannot propose', ARRAY[
  $zz$pg_temp.fails($q$SELECT pickup_propose_appointment(pg_temp.u(900),pg_temp.u(30),now()+interval '1 day')$q$, '%order not found%')$zz$]);
SELECT pg_temp.check('a time after day 7 is refused', ARRAY[
  $zz$pg_temp.fails($q$SELECT pickup_propose_appointment(pg_temp.u(900),pg_temp.u(20),now()+interval '10 days')$q$, '%before the deadline%')$zz$]);
SELECT pg_temp.check('one person agreeing to more time is not enough', ARRAY[
  $zz$NOT (pickup_agree_extension(pg_temp.u(900),pg_temp.u(20))->>'extended')::boolean$zz$,
  $zz$pg_temp.fails($q$SELECT pickup_propose_appointment(pg_temp.u(900),pg_temp.u(20),now()+interval '10 days')$q$, '%before the deadline%')$zz$]);
SELECT pg_temp.check('when both agree, day 10 is allowed and day 15 is not', ARRAY[
  $zz$(pickup_agree_extension(pg_temp.u(900),pg_temp.u(10))->>'extended')::boolean$zz$,
  $zz$pg_temp.fails($q$SELECT pickup_propose_appointment(pg_temp.u(900),pg_temp.u(20),now()+interval '15 days')$q$, '%before the deadline%')$zz$]);
CREATE TEMP TABLE a1 AS SELECT pickup_propose_appointment(pg_temp.u(900),pg_temp.u(20),now()+interval '10 days') id;
SELECT pg_temp.check('the person who proposed cannot confirm their own proposal', ARRAY[
  $zz$pg_temp.fails(format($q$SELECT pickup_answer_appointment(%L,pg_temp.u(20),true)$q$, (SELECT id FROM a1)), '%appointment not found%')$zz$]);
SELECT pg_temp.check('the seller confirming cannot name a different place either', ARRAY[
  $zz$pg_temp.fails(format($q$SELECT pickup_answer_appointment(%L,pg_temp.u(10),true,42.9500,-78.7000,'9 Other Road')$q$, (SELECT id FROM a1)), '%fixed when the order was paid%')$zz$]);
SELECT pg_temp.check('both agreed: the appointment is confirmed', ARRAY[
  $zz$(SELECT (pickup_answer_appointment(id,pg_temp.u(10),true,42.8864,-78.8784,'1 Test Plaza, Buffalo NY')->>'confirmed')::boolean FROM a1)$zz$]);
CREATE TEMP TABLE a2 AS SELECT pickup_propose_appointment(pg_temp.u(900),pg_temp.u(20),now()+interval '11 days') id;
SELECT pg_temp.check('a free reschedule with enough notice moves the appointment', ARRAY[
  $zz$(SELECT (pickup_answer_appointment(id,pg_temp.u(10),true,42.8864,-78.8784,'1 Test Plaza, Buffalo NY')->>'confirmed')::boolean FROM a2)$zz$,
  $zz$(SELECT status='superseded' FROM order_pickup_appointments WHERE id=(SELECT id FROM a1))$zz$,
  $zz$(SELECT buyer_reschedules=1 AND seller_reschedules=0 FROM order_pickup_details WHERE order_id=pg_temp.u(900))$zz$]);
SELECT pg_temp.check('the same person has no second free reschedule', ARRAY[
  $zz$pg_temp.fails($q$SELECT pickup_propose_appointment(pg_temp.u(900),pg_temp.u(20),now()+interval '12 days')$q$, '%already used%')$zz$]);
UPDATE order_pickup_appointments SET starts_at = now()+interval '6 hours' WHERE id=(SELECT id FROM a2);
SELECT pg_temp.check('a reschedule with less than 12 hours notice is refused', ARRAY[
  $zz$pg_temp.fails($q$SELECT pickup_propose_appointment(pg_temp.u(900),pg_temp.u(10),now()+interval '2 days',42.8864,-78.8784,'x')$q$, '%12 hours notice%')$zz$]);

-- ── The exact address
SELECT pg_temp.check('no address before both liveness checks', ARRAY[
  $zz$(pickup_meeting_address(pg_temp.u(900),pg_temp.u(20))->>'reason')='liveness_required'$zz$]);
SELECT pg_temp.check('a liveness result needs a real provider reference', ARRAY[
  $zz$pg_temp.fails($q$SELECT pickup_record_liveness(pg_temp.u(900),pg_temp.u(20),'','')$q$, '%provider result%')$zz$]);
SELECT pickup_record_liveness(pg_temp.u(900),pg_temp.u(20),'test','b'); 
SELECT pg_temp.check('one liveness check is not enough', ARRAY[
  $zz$(pickup_meeting_address(pg_temp.u(900),pg_temp.u(20))->>'reason')='liveness_required'$zz$]);
SELECT pickup_record_liveness(pg_temp.u(900),pg_temp.u(10),'test','s');
SELECT pg_temp.check('no address earlier than 10 minutes before', ARRAY[
  $zz$(pickup_meeting_address(pg_temp.u(900),pg_temp.u(20))->>'reason')='too_early'$zz$]);
UPDATE order_pickup_appointments SET starts_at = now()+interval '11 minutes' WHERE id=(SELECT id FROM a2);
SELECT pg_temp.check('11 minutes before is still too early', ARRAY[
  $zz$(pickup_meeting_address(pg_temp.u(900),pg_temp.u(10))->>'reason')='too_early'$zz$]);
UPDATE order_pickup_appointments SET starts_at = now()+interval '9 minutes' WHERE id=(SELECT id FROM a2);
SELECT pg_temp.check('inside 10 minutes both people get the address, and each view is logged', ARRAY[
  $zz$(pickup_meeting_address(pg_temp.u(900),pg_temp.u(20))->>'address')='1 Test Plaza, Buffalo NY 14201'$zz$,
  $zz$(pickup_meeting_address(pg_temp.u(900),pg_temp.u(10))->>'available')::boolean$zz$,
  $zz$(SELECT count(*)=2 FROM order_pickup_events WHERE order_id=pg_temp.u(900) AND kind='address_view')$zz$]);
SELECT pg_temp.check('an outsider never gets the address', ARRAY[
  $zz$pg_temp.fails($q$SELECT pickup_meeting_address(pg_temp.u(900),pg_temp.u(30))$q$, '%order not found%')$zz$]);

-- ── Arriving
UPDATE order_pickup_appointments SET starts_at = now()+interval '30 minutes' WHERE id=(SELECT id FROM a2);
SELECT pg_temp.check('checking in 30 minutes early is refused', ARRAY[
  $zz$(pg_temp.arrive(pg_temp.u(900),pg_temp.u(20))->>'reason')='too_early'$zz$]);
UPDATE order_pickup_appointments SET starts_at = now()+interval '5 minutes' WHERE id=(SELECT id FROM a2);
SELECT pg_temp.check('a 45 m reading is refused (limit 30 m)', ARRAY[
  $zz$(pickup_check_in(pg_temp.u(900),pg_temp.u(20),42.8867,-78.8784,45,now())->>'reason')='inaccurate'$zz$]);
SELECT pg_temp.check('a 90-second-old reading is refused (limit 60 s)', ARRAY[
  $zz$(pickup_check_in(pg_temp.u(900),pg_temp.u(20),42.8867,-78.8784,10,now()-interval '90 seconds')->>'reason')='stale'$zz$]);
SELECT pg_temp.check('about 400 ft away is refused (limit 300 ft)', ARRAY[
  $zz$(pickup_check_in(pg_temp.u(900),pg_temp.u(20),42.8875,-78.8784,10,now())->>'reason')='too_far'$zz$]);
SELECT pg_temp.check('distance is measured correctly (0.0011 degrees north is about 401 ft)', ARRAY[
  $zz$round(pickup_distance_ft(42.8864,-78.8784,42.8875,-78.8784)) BETWEEN 399 AND 403$zz$]);
SELECT pg_temp.check('refused readings are kept as evidence and are not a penalty', ARRAY[
  $zz$(SELECT count(*)=4 FROM order_pickup_events WHERE order_id=pg_temp.u(900) AND kind='arrival_refused')$zz$,
  $zz$(SELECT count(*)=0 FROM pickup_strikes)$zz$,
  $zz$(SELECT count(*)=0 FROM pickup_penalties)$zz$]);
SELECT pg_temp.check('about 110 ft away with a good reading checks the buyer in', ARRAY[
  $zz$(pg_temp.arrive(pg_temp.u(900),pg_temp.u(20))->>'ok')::boolean$zz$,
  $zz$pickup_arrived(pg_temp.appt(pg_temp.u(900)),pg_temp.u(20))$zz$]);

-- ── Acceptance, then the code
SELECT pg_temp.check('the buyer cannot accept before the seller has arrived', ARRAY[
  $zz$(SELECT r->>'reason'='not_ready' AND r->'missing' ? 'seller_arrival' FROM pickup_accept_item(pg_temp.u(900),pg_temp.u(20)) r)$zz$]);
SELECT pg_temp.arrive(pg_temp.u(900),pg_temp.u(10));
SELECT pg_temp.check('before acceptance the buyer has no code', ARRAY[
  $zz$(SELECT code IS NULL FROM pickup_handoff_status(pg_temp.u(20), ARRAY[pg_temp.u(900)]))$zz$]);
SELECT pg_temp.check('the real code is useless before the buyer accepts', ARRAY[
  $zz$(SELECT r->>'reason'='not_ready' AND r->'missing' ? 'buyer_acceptance' FROM confirm_pickup_handoff(pg_temp.u(900),pg_temp.u(10),pg_temp.code(pg_temp.u(900))) r)$zz$,
  $zz$(SELECT status='pending' AND payout_eligible_at IS NULL FROM orders WHERE id=pg_temp.u(900))$zz$]);
SELECT pg_temp.check('the seller cannot accept for the buyer', ARRAY[
  $zz$pg_temp.fails($q$SELECT pickup_accept_item(pg_temp.u(900),pg_temp.u(10))$q$, '%order not found%')$zz$]);
CREATE TEMP TABLE c0 AS SELECT pg_temp.code(pg_temp.u(900)) c;
SELECT pg_temp.check('the buyer accepts the item', ARRAY[
  $zz$(pickup_accept_item(pg_temp.u(900),pg_temp.u(20))->>'ok')::boolean$zz$]);
SELECT pg_temp.check('now the buyer sees the code and the seller never does', ARRAY[
  $zz$(SELECT code = pg_temp.code(pg_temp.u(900)) FROM pickup_handoff_status(pg_temp.u(20), ARRAY[pg_temp.u(900)]))$zz$,
  $zz$(SELECT code IS NULL AND role='seller' FROM pickup_handoff_status(pg_temp.u(10), ARRAY[pg_temp.u(900)]))$zz$]);
SELECT pg_temp.check('a wrong code is refused with 4 tries left', ARRAY[
  $zz$(SELECT r->>'reason'='wrong_code' AND (r->>'attempts_left')::int=4 FROM confirm_pickup_handoff(pg_temp.u(900),pg_temp.u(10),pg_temp.wrong(pg_temp.u(900))) r)$zz$]);
UPDATE order_pickup_handoffs SET code_expires_at = now() - interval '1 second' WHERE order_id=pg_temp.u(900);
SELECT pg_temp.check('an expired code is refused and hidden', ARRAY[
  $zz$(confirm_pickup_handoff(pg_temp.u(900),pg_temp.u(10),pg_temp.code(pg_temp.u(900)))->>'reason')='code_expired'$zz$,
  $zz$(SELECT code IS NULL FROM pickup_handoff_status(pg_temp.u(20), ARRAY[pg_temp.u(900)]))$zz$]);
CREATE TEMP TABLE old_code AS SELECT code FROM order_pickup_handoffs WHERE order_id=pg_temp.u(900);
SELECT pg_temp.check('the buyer can ask for a fresh code', ARRAY[
  $zz$(pickup_accept_item(pg_temp.u(900),pg_temp.u(20))->>'ok')::boolean$zz$,
  $zz$(SELECT code_expires_at > now() + interval '14 minutes' FROM order_pickup_handoffs WHERE order_id=pg_temp.u(900))$zz$]);
SELECT pg_temp.check('the renewed code is different and the previous code no longer works', ARRAY[
  $zz$(SELECT h.code <> c.code FROM order_pickup_handoffs h, old_code c WHERE h.order_id=pg_temp.u(900))$zz$,
  $zz$(SELECT confirm_pickup_handoff(pg_temp.u(900),pg_temp.u(10),c.code)->>'reason'='wrong_code' FROM old_code c)$zz$,
  $zz$(SELECT picked_up_at IS NULL FROM order_pickup_handoffs WHERE order_id=pg_temp.u(900))$zz$]);
SELECT pg_temp.check('the buyer cannot complete their own pickup', ARRAY[
  $zz$pg_temp.fails(format($q$SELECT confirm_pickup_handoff(pg_temp.u(900),pg_temp.u(20),%L)$q$, pg_temp.code(pg_temp.u(900))), '%order not found%')$zz$]);
SELECT pg_temp.check('the right code completes the pickup', ARRAY[
  $zz$(SELECT (r->>'ok')::boolean AND NOT (r->>'already')::boolean FROM confirm_pickup_handoff(pg_temp.u(900),pg_temp.u(10),pg_temp.code(pg_temp.u(900))) r)$zz$]);
SELECT pg_temp.check('earnings become eligible exactly four hours later, not released', ARRAY[
  $zz$(SELECT status='delivered' AND payout_eligible_at = buyer_received_at + interval '4 hours' AND payout_paid_at IS NULL FROM orders WHERE id=pg_temp.u(900))$zz$]);
SELECT pg_temp.check('entering the code again changes nothing', ARRAY[
  $zz$(confirm_pickup_handoff(pg_temp.u(900),pg_temp.u(10),'000000')->>'already')::boolean$zz$,
  $zz$(SELECT count(*)=1 FROM payout_ledger_events WHERE order_id=pg_temp.u(900))$zz$,
  $zz$(SELECT count(*)=1 FROM order_pickup_events WHERE order_id=pg_temp.u(900) AND kind='completed')$zz$]);
SELECT pg_temp.check('after completion the address is gone and location is no longer followed', ARRAY[
  $zz$(pickup_meeting_address(pg_temp.u(900),pg_temp.u(20))->>'reason')='completed'$zz$,
  $zz$NOT (pickup_location_update(pg_temp.u(900),pg_temp.u(20),42.9,-78.9,10,now())->>'monitoring')::boolean$zz$]);

-- ── Five wrong codes
SELECT pg_temp.ready(pg_temp.u(902),pg_temp.u(10),pg_temp.u(21),4000);
SELECT pg_temp.arrive(pg_temp.u(902),pg_temp.u(10)); SELECT pg_temp.arrive(pg_temp.u(902),pg_temp.u(21)); SELECT pickup_accept_item(pg_temp.u(902),pg_temp.u(21));
SELECT confirm_pickup_handoff(pg_temp.u(902),pg_temp.u(10),pg_temp.wrong(pg_temp.u(902))) FROM generate_series(1,4);
SELECT pg_temp.check('the fifth wrong code locks for 15 minutes and warns the buyer', ARRAY[
  $zz$(confirm_pickup_handoff(pg_temp.u(902),pg_temp.u(10),pg_temp.wrong(pg_temp.u(902)))->>'reason')='locked'$zz$,
  $zz$(SELECT locked_until BETWEEN now()+interval '14 minutes' AND now()+interval '16 minutes' FROM order_pickup_handoffs WHERE order_id=pg_temp.u(902))$zz$,
  $zz$EXISTS (SELECT 1 FROM notifications WHERE user_id=pg_temp.u(21) AND body LIKE '%wrong pickup code was entered 5 times%')$zz$]);
SELECT pg_temp.check('while locked even the right code is refused', ARRAY[
  $zz$(confirm_pickup_handoff(pg_temp.u(902),pg_temp.u(10),pg_temp.code(pg_temp.u(902)))->>'reason')='locked'$zz$]);

-- ── Leaving the area, and "can't find each other"
SELECT pg_temp.ready(pg_temp.u(903),pg_temp.u(10),pg_temp.u(22),4000);
SELECT pg_temp.check('the extension needs a check-in first', ARRAY[
  $zz$(pickup_coordination_extend(pg_temp.u(903),pg_temp.u(22))->>'reason')='check_in_first'$zz$]);
SELECT pg_temp.arrive(pg_temp.u(903),pg_temp.u(10)); SELECT pg_temp.arrive(pg_temp.u(903),pg_temp.u(22)); SELECT pickup_accept_item(pg_temp.u(903),pg_temp.u(22));
SELECT pg_temp.check('about 400 ft away is still inside the 500 ft area', ARRAY[
  $zz$NOT (pickup_location_update(pg_temp.u(903),pg_temp.u(22),42.8875,-78.8784,10,now())->>'departed')::boolean$zz$]);
SELECT pg_temp.check('about 600 ft away counts as leaving', ARRAY[
  $zz$(pickup_location_update(pg_temp.u(903),pg_temp.u(22),42.88805,-78.8784,10,now())->>'departed')::boolean$zz$]);
SELECT pg_temp.check('leaving withdraws the code, asks about safety, and is not a penalty', ARRAY[
  $zz$(SELECT code IS NULL FROM pickup_handoff_status(pg_temp.u(22), ARRAY[pg_temp.u(903)]))$zz$,
  $zz$(SELECT r->>'reason'='not_ready' AND r->'missing' ? 'buyer_arrival' FROM confirm_pickup_handoff(pg_temp.u(903),pg_temp.u(10),pg_temp.code(pg_temp.u(903))) r)$zz$,
  $zz$EXISTS (SELECT 1 FROM notifications WHERE user_id=pg_temp.u(22) AND body LIKE '%Are you safe%')$zz$,
  $zz$(SELECT count(*)=0 FROM pickup_penalties)$zz$,
  $zz$(SELECT count(*)=0 FROM pickup_strikes)$zz$]);
SELECT pg_temp.check('coming back and checking in again restores the arrival', ARRAY[
  $zz$(pg_temp.arrive(pg_temp.u(903),pg_temp.u(22))->>'ok')::boolean$zz$,
  $zz$pickup_arrived(pg_temp.appt(pg_temp.u(903)),pg_temp.u(22))$zz$]);
SELECT pg_temp.check('"can''t find each other" works once and never stacks', ARRAY[
  $zz$(pickup_coordination_extend(pg_temp.u(903),pg_temp.u(22))->>'ok')::boolean$zz$,
  $zz$(pickup_coordination_extend(pg_temp.u(903),pg_temp.u(10))->>'reason')='already_used'$zz$,
  $zz$(pickup_coordination_extend(pg_temp.u(903),pg_temp.u(22))->>'reason')='already_used'$zz$]);

-- ── "I feel unsafe"
CREATE TEMP TABLE k_unsafe AS SELECT pickup_report_unsafe(pg_temp.u(903),pg_temp.u(22),'felt followed') id;
SELECT pg_temp.check('unsafe report freezes the handover and hides code and address', ARRAY[
  $zz$(SELECT hold_reason='safety' FROM order_pickup_details WHERE order_id=pg_temp.u(903))$zz$,
  $zz$(SELECT r->'missing' ? 'on_hold' FROM confirm_pickup_handoff(pg_temp.u(903),pg_temp.u(10),pg_temp.code(pg_temp.u(903))) r)$zz$,
  $zz$(pickup_meeting_address(pg_temp.u(903),pg_temp.u(10))->>'reason')='paused'$zz$,
  $zz$(pickup_accept_item(pg_temp.u(903),pg_temp.u(22))->'missing') ? 'on_hold'$zz$]);
SELECT pg_temp.check('the other person is told only that the appointment is paused', ARRAY[
  $zz$(SELECT count(*)=1 FROM notifications WHERE user_id=pg_temp.u(10) AND body='Appointment paused for administrative review.')$zz$,
  $zz$NOT EXISTS (SELECT 1 FROM notifications WHERE user_id=pg_temp.u(10) AND body ILIKE '%unsafe%')$zz$]);
SELECT pg_temp.check('Owner and Admin are alerted urgently, and a second tap makes no second case', ARRAY[
  $zz$EXISTS (SELECT 1 FROM notifications WHERE user_id=pg_temp.u(1) AND body LIKE 'URGENT%')$zz$,
  $zz$EXISTS (SELECT 1 FROM notifications WHERE user_id=pg_temp.u(2) AND body LIKE 'URGENT%')$zz$,
  $zz$pickup_report_unsafe(pg_temp.u(903),pg_temp.u(22)) = (SELECT id FROM k_unsafe)$zz$]);
SELECT pg_temp.check('a safety report is never an automatic penalty or strike', ARRAY[
  $zz$(SELECT count(*)=0 FROM pickup_penalties)$zz$,
  $zz$(SELECT count(*)=0 FROM pickup_strikes)$zz$]);

-- ── Rejecting the item
SELECT pg_temp.ready(pg_temp.u(904),pg_temp.u(10),pg_temp.u(23),4000);
SELECT pg_temp.arrive(pg_temp.u(904),pg_temp.u(10)); SELECT pg_temp.arrive(pg_temp.u(904),pg_temp.u(23)); SELECT pickup_accept_item(pg_temp.u(904),pg_temp.u(23));
SELECT pg_temp.check('a rejection needs one of the approved reasons', ARRAY[
  $zz$pg_temp.fails($q$SELECT pickup_reject_item(pg_temp.u(904),pg_temp.u(23),'did not like the seller','x')$q$, '%choose a reason%')$zz$]);
SELECT pg_temp.check('a rejection needs an explanation', ARRAY[
  $zz$pg_temp.fails($q$SELECT pickup_reject_item(pg_temp.u(904),pg_temp.u(23),'wrong_item','  ')$q$, '%explanation is required%')$zz$]);
CREATE TEMP TABLE k_rej AS SELECT pickup_reject_item(pg_temp.u(904),pg_temp.u(23),'undisclosed_damage','Corner is creased; not in the listing photos.') id;
SELECT pg_temp.check('a rejection (no photos needed) opens a review with 48 hours to respond', ARRAY[
  $zz$(SELECT kind='rejection' AND status='awaiting_response' AND respond_by BETWEEN now()+interval '47 hours' AND now()+interval '49 hours' FROM order_pickup_cases WHERE id=(SELECT id FROM k_rej))$zz$]);
SELECT pg_temp.check('a rejection blocks the code and holds the order', ARRAY[
  $zz$(SELECT r->'missing' ? 'on_hold' FROM confirm_pickup_handoff(pg_temp.u(904),pg_temp.u(10),pg_temp.code(pg_temp.u(904))) r)$zz$,
  $zz$(SELECT code IS NULL FROM pickup_handoff_status(pg_temp.u(23), ARRAY[pg_temp.u(904)]))$zz$,
  $zz$(SELECT status='pending' AND payout_eligible_at IS NULL FROM orders WHERE id=pg_temp.u(904))$zz$]);
SELECT pg_temp.check('seller, Owner and Admin are told about the rejection', ARRAY[
  $zz$EXISTS (SELECT 1 FROM notifications WHERE user_id=pg_temp.u(10) AND body LIKE '%did not accept%')$zz$,
  $zz$EXISTS (SELECT 1 FROM notifications WHERE user_id=pg_temp.u(1) AND body LIKE '%rejected an item%')$zz$,
  $zz$EXISTS (SELECT 1 FROM notifications WHERE user_id=pg_temp.u(2) AND body LIKE '%rejected an item%')$zz$]);
SELECT pg_temp.check('a rejection is not a no-show: no penalty, no strike, even once confirmed', ARRAY[
  $zz$(pickup_respond_case((SELECT id FROM k_rej),pg_temp.u(10),'It was disclosed in photo 3.')->>'ok')::boolean$zz$,
  $zz$(pickup_decide_case((SELECT id FROM k_rej),pg_temp.u(2),'confirmed','Damage not visible in listing photos')->>'decision')='confirmed'$zz$,
  $zz$(SELECT count(*)=0 FROM pickup_penalties)$zz$,
  $zz$(SELECT count(*)=0 FROM pickup_strikes)$zz$,
  $zz$(SELECT hold_reason='rejection' FROM order_pickup_details WHERE order_id=pg_temp.u(904))$zz$]);

-- ── An open dispute blocks completion
SELECT pg_temp.ready(pg_temp.u(905),pg_temp.u(10),pg_temp.u(20),4000);
SELECT pg_temp.arrive(pg_temp.u(905),pg_temp.u(10)); SELECT pg_temp.arrive(pg_temp.u(905),pg_temp.u(20)); SELECT pickup_accept_item(pg_temp.u(905),pg_temp.u(20));
INSERT INTO disputes(order_id) VALUES (pg_temp.u(905));
SELECT pg_temp.check('an open dispute blocks the handover', ARRAY[
  $zz$(SELECT r->'missing' ? 'dispute_open' FROM confirm_pickup_handoff(pg_temp.u(905),pg_temp.u(10),pg_temp.code(pg_temp.u(905))) r)$zz$]);

-- ── Buyer no-show on a $200 item (the Owner's worked example)
SELECT pg_temp.ready(pg_temp.u(906),pg_temp.u(11),pg_temp.u(21),20000);
SELECT pg_temp.check('the $200 order paid a $4 protection fee into the Verification Fund', ARRAY[
  $zz$(SELECT sum(amount_cents)=400 FROM verification_fund_ledger WHERE order_id=pg_temp.u(906))$zz$]);
SELECT pg_temp.check('nobody can report a no-show without checking in themselves', ARRAY[
  $zz$pg_temp.fails($q$SELECT pickup_report_no_show(pg_temp.u(906),pg_temp.u(11))$q$, '%check in at the meeting place first%')$zz$]);
SELECT pg_temp.arrive(pg_temp.u(906),pg_temp.u(11));
SELECT pg_temp.later(pg_temp.u(906), 14);
SELECT pg_temp.check('14 minutes late is inside the 15-minute grace period', ARRAY[
  $zz$pg_temp.fails($q$SELECT pickup_report_no_show(pg_temp.u(906),pg_temp.u(11))$q$, '%waiting time is not over%')$zz$]);
SELECT pickup_coordination_extend(pg_temp.u(906),pg_temp.u(11)); SELECT pg_temp.later(pg_temp.u(906), 20);
SELECT pg_temp.check('after "can''t find each other", 20 minutes is still inside the 30-minute wait', ARRAY[
  $zz$pg_temp.fails($q$SELECT pickup_report_no_show(pg_temp.u(906),pg_temp.u(11))$q$, '%waiting time is not over%')$zz$]);
SELECT pg_temp.later(pg_temp.u(906), 31);
CREATE TEMP TABLE k_b AS SELECT pickup_report_no_show(pg_temp.u(906),pg_temp.u(11)) id;
SELECT pg_temp.check('the report gives the buyer 24 hours to explain and charges nothing', ARRAY[
  $zz$(SELECT kind='no_show_buyer' AND status='awaiting_response' AND respond_by BETWEEN now()+interval '23 hours' AND now()+interval '25 hours' FROM order_pickup_cases WHERE id=(SELECT id FROM k_b))$zz$,
  $zz$(SELECT count(*)=0 FROM pickup_penalties)$zz$,
  $zz$EXISTS (SELECT 1 FROM notifications WHERE user_id=pg_temp.u(21) AND body LIKE '%within 24 hours%')$zz$]);
SELECT pg_temp.check('nobody can decide while the 24 hours are running', ARRAY[
  $zz$pg_temp.fails(format($q$SELECT pickup_decide_case(%L,pg_temp.u(2),'confirmed','x')$q$, (SELECT id FROM k_b)), '%still has time to respond%')$zz$]);
SELECT pg_temp.check('a member cannot decide a case', ARRAY[
  $zz$pg_temp.fails(format($q$SELECT pickup_decide_case(%L,pg_temp.u(11),'confirmed','x')$q$, (SELECT id FROM k_b)), '%only the Owner or an Admin%')$zz$]);
SELECT pg_temp.check('only the accused person can respond', ARRAY[
  $zz$pg_temp.fails(format($q$SELECT pickup_respond_case(%L,pg_temp.u(11),'x')$q$, (SELECT id FROM k_b)), '%case not found%')$zz$]);
SELECT pickup_respond_case((SELECT id FROM k_b),pg_temp.u(21),'I forgot.');
CREATE TEMP TABLE d_b AS SELECT pickup_decide_case((SELECT id FROM k_b),pg_temp.u(2),'confirmed','No arrival recorded; buyer admits forgetting') r;
SELECT pg_temp.check('$200 buyer no-show: $10 penalty, the $4 fee counts toward it, merchandise refund is $194, tax in full', ARRAY[
  $zz$(SELECT (r->>'penalty_cents')::int=1000 AND (r->>'refund_merchandise_cents')::int=19400
  AND (r->>'refund_protection_fee_cents')::int=0 AND r->>'refund_tax'='full' FROM d_b)$zz$,
  $zz$(SELECT fee_offset_cents=400 AND penalty_cents=1000 FROM pickup_penalties WHERE order_id=pg_temp.u(906))$zz$]);
SELECT pg_temp.check('no credit exists until the reduced refund has really gone out', ARRAY[
  $zz$pg_temp.wallet(pg_temp.u(11))=0$zz$,
  $zz$(SELECT collected_cents=0 FROM pickup_penalties WHERE order_id=pg_temp.u(906))$zz$]);
SELECT pickup_buyer_refund_recorded((r->>'penalty_id')::uuid,'re_test_1') FROM d_b;
SELECT pg_temp.check('then the seller gets $8 wallet credit and PullBid Live $2', ARRAY[
  $zz$pg_temp.wallet(pg_temp.u(11))=800$zz$,
  $zz$(SELECT compensated_cents=800 AND revenue_cents=200 AND collected_cents=1000 FROM pickup_penalties WHERE order_id=pg_temp.u(906))$zz$]);
SELECT pickup_buyer_refund_recorded((r->>'penalty_id')::uuid,'re_test_1') FROM d_b;
SELECT pg_temp.check('recording the refund twice pays nothing twice', ARRAY[
  $zz$pg_temp.wallet(pg_temp.u(11))=800$zz$,
  $zz$(SELECT revenue_cents=200 FROM pickup_penalties WHERE order_id=pg_temp.u(906))$zz$]);
SELECT pg_temp.check('the $4 leaves the Verification Fund as penalty money, so it is never counted twice', ARRAY[
  $zz$(SELECT sum(amount_cents)=0 FROM verification_fund_ledger WHERE order_id=pg_temp.u(906))$zz$]);
SELECT pg_temp.check('first confirmed strike is an official warning, not a suspension', ARRAY[
  $zz$(SELECT (r->>'strikes')::int=1 FROM d_b)$zz$,
  $zz$NOT pickup_suspended(pg_temp.u(21))$zz$,
  $zz$EXISTS (SELECT 1 FROM notifications WHERE user_id=pg_temp.u(21) AND body LIKE 'Official warning%')$zz$]);
SELECT pg_temp.check('a decided case cannot be decided again', ARRAY[
  $zz$pg_temp.fails(format($q$SELECT pickup_decide_case(%L,pg_temp.u(1),'dismissed','x')$q$, (SELECT id FROM k_b)), '%already decided%')$zz$]);

-- ── Seller no-show on a $300 item
SELECT pg_temp.ready(pg_temp.u(907),pg_temp.u(12),pg_temp.u(20),30000);
SELECT pg_temp.arrive(pg_temp.u(907),pg_temp.u(20)); SELECT pg_temp.later(pg_temp.u(907), 16);
CREATE TEMP TABLE k_s AS SELECT pickup_report_no_show(pg_temp.u(907),pg_temp.u(20)) id;
UPDATE order_pickup_cases SET respond_by = now() - interval '1 minute' WHERE id=(SELECT id FROM k_s);
CREATE TEMP TABLE d_s AS SELECT pickup_decide_case((SELECT id FROM k_s),pg_temp.u(1),'confirmed','No arrival and no response in 24 hours') r;
SELECT pg_temp.check('seller no-show: the buyer is refunded everything', ARRAY[
  $zz$(SELECT (r->>'refund_merchandise_cents')::int=30000 AND (r->>'refund_protection_fee_cents')::int=600 AND r->>'refund_tax'='full' AND r->>'refund_processing'='full' FROM d_s)$zz$]);
SELECT pg_temp.check('the seller owes the $15 penalty and cannot withdraw', ARRAY[
  $zz$seller_debt_balance(pg_temp.u(12))=1500$zz$,
  $zz$NOT seller_withdrawal_allowed(pg_temp.u(12))$zz$]);
SELECT pg_temp.check('the buyer gets no credit against money that has not been recovered', ARRAY[
  $zz$pg_temp.wallet(pg_temp.u(20))=0$zz$]);
SELECT pg_temp.check('recovering $5 from the seller''s next earnings gives the buyer $4 and PullBid Live $1', ARRAY[
  $zz$(SELECT (r->>'recovered_cents')::int=500 AND (r->>'payable_cents')::int=0 AND (r->>'debt_left_cents')::int=1000
  FROM recover_seller_debt(pg_temp.u(12),500,NULL,'payout-1') r)$zz$,
  $zz$pg_temp.wallet(pg_temp.u(20))=400$zz$,
  $zz$(SELECT revenue_cents=100 FROM pickup_penalties WHERE order_id=pg_temp.u(907))$zz$]);
SELECT pg_temp.check('the same payout never recovers twice', ARRAY[
  $zz$(SELECT (r->>'already')::boolean AND (r->>'recovered_cents')::int=500 FROM recover_seller_debt(pg_temp.u(12),500,NULL,'payout-1') r)$zz$,
  $zz$seller_debt_balance(pg_temp.u(12))=1000$zz$,
  $zz$pg_temp.wallet(pg_temp.u(20))=400$zz$]);
SELECT pg_temp.check('the rest is recovered later: buyer ends with $12, PullBid Live $3, seller is paid the remainder and may withdraw again', ARRAY[
  $zz$(SELECT (r->>'recovered_cents')::int=1000 AND (r->>'payable_cents')::int=4000
  FROM recover_seller_debt(pg_temp.u(12),5000,NULL,'payout-2') r)$zz$,
  $zz$pg_temp.wallet(pg_temp.u(20))=1200$zz$,
  $zz$(SELECT revenue_cents=300 AND collected_cents=1500 FROM pickup_penalties WHERE order_id=pg_temp.u(907))$zz$,
  $zz$seller_withdrawal_allowed(pg_temp.u(12))$zz$]);
SELECT pg_temp.check('with no debt, earnings pass through untouched', ARRAY[
  $zz$(SELECT (r->>'recovered_cents')::int=0 AND (r->>'payable_cents')::int=2500 FROM recover_seller_debt(pg_temp.u(12),2500,NULL,'payout-3') r)$zz$]);
SELECT pg_temp.check('the seller''s $6 protection-fee refund leaves the Verification Fund', ARRAY[
  $zz$(SELECT sum(amount_cents)=0 FROM verification_fund_ledger WHERE order_id=pg_temp.u(907))$zz$]);

-- ── A report that is not confirmed
SELECT pg_temp.ready(pg_temp.u(908),pg_temp.u(10),pg_temp.u(22),4000);
SELECT pg_temp.arrive(pg_temp.u(908),pg_temp.u(10)); SELECT pg_temp.later(pg_temp.u(908), 16);
CREATE TEMP TABLE k_d AS SELECT pickup_report_no_show(pg_temp.u(908),pg_temp.u(10)) id;
SELECT pickup_respond_case((SELECT id FROM k_d),pg_temp.u(22),'My phone had no signal; I was there. Photo attached.');
SELECT pg_temp.check('a dismissed report charges nothing, gives no strike and reopens the pickup', ARRAY[
  $zz$(pickup_decide_case((SELECT id FROM k_d),pg_temp.u(2),'dismissed','Buyer shown to be present')->>'decision')='dismissed'$zz$,
  $zz$NOT EXISTS (SELECT 1 FROM pickup_penalties WHERE order_id=pg_temp.u(908))$zz$,
  $zz$NOT EXISTS (SELECT 1 FROM pickup_strikes WHERE user_id=pg_temp.u(22))$zz$,
  $zz$(SELECT hold_reason IS NULL AND cancelled_at IS NULL FROM order_pickup_details WHERE order_id=pg_temp.u(908))$zz$]);
SELECT pg_temp.check('if the other person did check in, it cannot be reported as a no-show', ARRAY[
  $zz$(pg_temp.arrive(pg_temp.u(908),pg_temp.u(22))->>'reason')='window_closed'$zz$,
  $zz$(SELECT count(*)=0 FROM order_pickup_events WHERE order_id=pg_temp.u(907) AND user_id=pg_temp.u(12) AND kind='arrival')$zz$]);

-- ── Three strikes
CREATE FUNCTION pg_temp.strike_buyer(_o uuid) RETURNS int LANGUAGE plpgsql AS $$
DECLARE _k uuid;
BEGIN
  PERFORM pg_temp.ready(_o,pg_temp.u(11),pg_temp.u(21),4000); PERFORM pg_temp.arrive(_o,pg_temp.u(11)); PERFORM pg_temp.later(_o,16);
  _k := pickup_report_no_show(_o,pg_temp.u(11)); UPDATE order_pickup_cases SET respond_by = now()-interval '1 minute' WHERE id=_k;
  RETURN (pickup_decide_case(_k,pg_temp.u(1),'confirmed','No arrival, no response')->>'strikes')::int;
END $$;
SELECT pg_temp.check('second confirmed strike is a final warning', ARRAY[
  $zz$pg_temp.strike_buyer(pg_temp.u(909))=2$zz$,
  $zz$NOT pickup_suspended(pg_temp.u(21))$zz$,
  $zz$EXISTS (SELECT 1 FROM notifications WHERE user_id=pg_temp.u(21) AND body LIKE 'Final warning%')$zz$]);
SELECT pg_temp.check('third confirmed strike suspends Local Pickup and asks the Owner/Admin to review', ARRAY[
  $zz$pg_temp.strike_buyer(pg_temp.u(910))=3$zz$,
  $zz$pickup_suspended(pg_temp.u(21))$zz$,
  $zz$EXISTS (SELECT 1 FROM notifications WHERE user_id=pg_temp.u(1) AND body LIKE '%suspended from Local Pickup. Review required%')$zz$]);
INSERT INTO orders(id,seller_id,buyer_id,amount,tracking_number,shipping_status) VALUES (pg_temp.u(911),pg_temp.u(10),pg_temp.u(21),40,NULL,'pending_shipment');
SELECT pg_temp.check('a suspended member cannot start a new pickup', ARRAY[
  $zz$pg_temp.fails($q$SELECT pg_temp.pb(pg_temp.u(911),4000,80,'v1',now())$q$, '%suspended%')$zz$]);
SELECT pg_temp.check('a member cannot lift a suspension', ARRAY[
  $zz$pg_temp.fails($q$SELECT pickup_review_suspension(pg_temp.u(21),pg_temp.u(21),true,'please')$q$, '%only the Owner or an Admin%')$zz$]);
SELECT pg_temp.check('after Owner/Admin review the member can use Local Pickup again', ARRAY[
  $zz$(pickup_review_suspension(pg_temp.u(2),pg_temp.u(21),true,'Reviewed; reinstated')->>'lifted')::boolean$zz$,
  $zz$NOT pickup_suspended(pg_temp.u(21))$zz$,
  $zz$NOT (pg_temp.pb(pg_temp.u(911),4000,80,'v1',now())->>'already')::boolean$zz$]);

-- ── One-time $5 seller verification fee
INSERT INTO orders(seller_id,buyer_id,amount,payment_status,status) VALUES (pg_temp.u(13),pg_temp.u(20),30,'paid','delivered'),(pg_temp.u(13),pg_temp.u(20),19,'paid','delivered');
SELECT pg_temp.check('$49 of shipped and Live sales: no fee yet', ARRAY[
  $zz$NOT (assess_seller_verification_fee(pg_temp.u(13))->>'assessed')::boolean$zz$,
  $zz$seller_debt_balance(pg_temp.u(13))=0$zz$]);
INSERT INTO orders(seller_id,buyer_id,amount,payment_status,status) VALUES (pg_temp.u(13),pg_temp.u(20),100,'awaiting_payment','pending'),(pg_temp.u(13),pg_temp.u(20),100,'paid','cancelled');
SELECT pg_temp.check('unpaid and cancelled sales do not count', ARRAY[
  $zz$NOT (assess_seller_verification_fee(pg_temp.u(13))->>'assessed')::boolean$zz$]);
UPDATE orders SET amount=20 WHERE seller_id=pg_temp.u(13) AND amount=19;
SELECT pg_temp.check('$30 Marketplace + $20 Live reaches $50: the $5 fee is owed, nothing was charged up front', ARRAY[
  $zz$(assess_seller_verification_fee(pg_temp.u(13))->>'assessed')::boolean$zz$,
  $zz$seller_debt_balance(pg_temp.u(13))=500$zz$]);
INSERT INTO orders(seller_id,buyer_id,amount,payment_status,status) VALUES (pg_temp.u(13),pg_temp.u(20),500,'paid','delivered');
SELECT pg_temp.check('the fee is never charged a second time', ARRAY[
  $zz$(assess_seller_verification_fee(pg_temp.u(13))->>'already')::boolean$zz$,
  $zz$seller_debt_balance(pg_temp.u(13))=500$zz$,
  $zz$(SELECT count(*)=1 FROM seller_debts WHERE seller_id=pg_temp.u(13))$zz$]);
SELECT pg_temp.check('the fee reaches the Verification Fund only when it is actually collected', ARRAY[
  $zz$(SELECT (verification_fund_summary()->>'seller_fees_cents')::int=0)$zz$,
  $zz$(SELECT (r->>'recovered_cents')::int=500 AND (r->>'payable_cents')::int=1500 FROM recover_seller_debt(pg_temp.u(13),2000,NULL,'payout-13') r)$zz$,
  $zz$(verification_fund_summary()->>'seller_fees_cents')::int=500$zz$]);
INSERT INTO orders(id,seller_id,buyer_id,amount,payment_status,status,tracking_number) SELECT pg_temp.u(920+n),pg_temp.u(14),pg_temp.u(20),100,'paid','delivered',NULL FROM generate_series(1,5) n;
SELECT register_pickup_order(pg_temp.u(920+n)) FROM generate_series(1,5) n;
SELECT pg_temp.check('a pickup-only seller with $500 of pickup sales owes no verification fee', ARRAY[
  $zz$NOT (assess_seller_verification_fee(pg_temp.u(14))->>'assessed')::boolean$zz$,
  $zz$(assess_seller_verification_fee(pg_temp.u(14))->>'qualifying_cents')::int=0$zz$,
  $zz$seller_debt_balance(pg_temp.u(14))=0$zz$]);
INSERT INTO orders(seller_id,buyer_id,amount,payment_status,status) VALUES (pg_temp.u(14),pg_temp.u(20),50,'paid','delivered');
SELECT pg_temp.check('once that seller ships $50 of orders the standard fee applies', ARRAY[
  $zz$(assess_seller_verification_fee(pg_temp.u(14))->>'assessed')::boolean$zz$,
  $zz$seller_debt_balance(pg_temp.u(14))=500$zz$]);
INSERT INTO profiles(id) VALUES (pg_temp.u(15)),(pg_temp.u(16)) ON CONFLICT DO NOTHING;
INSERT INTO orders(seller_id,buyer_id,amount,payment_status,status,paid_at) VALUES (pg_temp.u(15),pg_temp.u(20),60,'paid','delivered',now()),(pg_temp.u(16),pg_temp.u(20),20,'paid','delivered',now());
SELECT pg_temp.check('a seller sees the rule and their own progress before any fee exists', ARRAY[
  $zz$(SELECT NOT (r->>'assessed')::boolean AND (r->>'fee_cents')::int=500 AND (r->>'threshold_cents')::int=5000 AND (r->>'qualifying_cents')::int=2000 FROM pickup_seller_fee_status(pg_temp.u(16)) r)$zz$]);
CREATE TEMP TABLE svf_sweep AS SELECT pickup_assess_seller_fees_due() r;
SELECT pg_temp.check('the scheduled check records the fee once for sellers who reached $50 of shipped sales, and only for them', ARRAY[
  $zz$(SELECT (r->>'assessed')::int >= 1 FROM svf_sweep)$zz$,
  $zz$seller_debt_balance(pg_temp.u(15))=500 AND seller_debt_balance(pg_temp.u(16))=0$zz$,
  $zz$(SELECT (pickup_assess_seller_fees_due()->>'assessed')::int = 0)$zz$,
  $zz$(SELECT count(*)=1 FROM seller_debts WHERE seller_id=pg_temp.u(15) AND kind='verification_fee')$zz$,
  $zz$(SELECT (r->>'assessed')::boolean AND (r->>'amount_cents')::int=500 AND (r->>'recovered_cents')::int=0 FROM pickup_seller_fee_status(pg_temp.u(15)) r)$zz$,
  $zz$NOT has_function_privilege('authenticated','pickup_seller_fee_status(uuid)','EXECUTE')$zz$]);
SELECT seller_debt_add(pg_temp.u(14),'shipping_adjustment',300,NULL,NULL,'ship-adj-1','Label cost more than charged');
SELECT pg_temp.check('debts are recovered oldest first and never more than is owed', ARRAY[
  $zz$(SELECT (r->>'recovered_cents')::int=600 AND (r->>'payable_cents')::int=0 AND (r->>'debt_left_cents')::int=200 FROM recover_seller_debt(pg_temp.u(14),600,NULL,'payout-14') r)$zz$,
  $zz$(SELECT recovered_cents=500 FROM seller_debts WHERE seller_id=pg_temp.u(14) AND kind='verification_fee')$zz$,
  $zz$(SELECT recovered_cents=100 FROM seller_debts WHERE seller_id=pg_temp.u(14) AND kind='shipping_adjustment')$zz$]);

-- ── Compensation Wallet spending (seller 11 holds $8 + two later $1.60 credits? check exact)
SELECT pickup_buyer_refund_recorded(id,'re_'||id) FROM pickup_penalties WHERE responsible='buyer' AND collected_cents=0;
CREATE TEMP TABLE w0 AS SELECT pg_temp.wallet(pg_temp.u(11)) c;
SELECT pg_temp.check('seller 11 holds $8.00 + $1.60 + $1.60 from three confirmed buyer no-shows', ARRAY[
  $zz$(SELECT c=1120 FROM w0)$zz$]);
SELECT pg_temp.check('a hold can never exceed the available credit', ARRAY[
  $zz$compensation_reserve(pg_temp.u(11),5000,'bid:1')=1120$zz$,
  $zz$pg_temp.wallet(pg_temp.u(11))=0$zz$,
  $zz$(SELECT reserved_cents=1120 FROM compensation_balance(pg_temp.u(11)))$zz$]);
SELECT pg_temp.check('the same bid asking again gets the same hold, and a second purchase gets nothing', ARRAY[
  $zz$compensation_reserve(pg_temp.u(11),5000,'bid:1')=1120$zz$,
  $zz$compensation_reserve(pg_temp.u(11),500,'order:2')=0$zz$]);
SELECT pg_temp.check('being outbid returns the whole hold, once', ARRAY[
  $zz$compensation_release('bid:1')=1120$zz$,
  $zz$compensation_release('bid:1')=0$zz$,
  $zz$pg_temp.wallet(pg_temp.u(11))=1120$zz$]);
SELECT pg_temp.check('a $5 purchase holds $5 and leaves the rest', ARRAY[
  $zz$compensation_reserve(pg_temp.u(11),500,'order:3')=500$zz$,
  $zz$pg_temp.wallet(pg_temp.u(11))=620$zz$]);
SELECT pg_temp.check('settling spends it exactly once', ARRAY[
  $zz$compensation_settle('order:3')=500$zz$,
  $zz$compensation_settle('order:3')=500$zz$,
  $zz$compensation_release('order:3')=0$zz$,
  $zz$(SELECT available_cents=620 AND reserved_cents=0 AND redeemed_cents=500 FROM compensation_balance(pg_temp.u(11)))$zz$]);
SELECT pg_temp.check('a winning bid that ends lower spends less and returns the difference', ARRAY[
  $zz$compensation_reserve(pg_temp.u(11),600,'bid:4')=600$zz$,
  $zz$compensation_settle('bid:4',450)=450$zz$,
  $zz$pg_temp.wallet(pg_temp.u(11))=170$zz$]);
SELECT pg_temp.check('a refund puts the credit part back in the wallet, never more than was spent, never twice', ARRAY[
  $zz$compensation_restore('order:3',900,'refund-a')=500$zz$,
  $zz$compensation_restore('order:3',500,'refund-b')=0$zz$,
  $zz$compensation_restore('order:3',500,'refund-a')=0$zz$,
  $zz$(SELECT available_cents=670 AND restored_cents=500 FROM compensation_balance(pg_temp.u(11)))$zz$]);
SELECT pg_temp.check('another member cannot use someone else''s reference', ARRAY[
  $zz$pg_temp.fails($q$SELECT compensation_reserve(pg_temp.u(20),100,'bid:4')$q$, '%another member%')$zz$]);
SELECT pg_temp.check('every cent of wallet credit is backed by a collected penalty', ARRAY[
  $zz$(SELECT COALESCE(sum(available_delta),0) FROM compensation_ledger WHERE kind='credit') = (SELECT sum(compensated_cents) FROM pickup_penalties)$zz$,
  $zz$(SELECT sum(compensated_cents + revenue_cents) = sum(collected_cents) FROM pickup_penalties)$zz$,
  $zz$(SELECT sum(available_delta + reserved_delta) FROM compensation_ledger) = (SELECT sum(compensated_cents) FROM pickup_penalties) - 450$zz$]);
SELECT pg_temp.check('wallet, fund and evidence records cannot be edited or deleted', ARRAY[
  $zz$pg_temp.fails($q$UPDATE compensation_ledger SET available_delta = 999999$q$, '%permanent%')$zz$,
  $zz$pg_temp.fails($q$DELETE FROM verification_fund_ledger$q$, '%permanent%')$zz$,
  $zz$pg_temp.fails($q$DELETE FROM order_pickup_events$q$, '%permanent%')$zz$,
  $zz$pg_temp.fails($q$UPDATE seller_debt_recoveries SET amount_cents=1$q$, '%permanent%')$zz$]);

-- ── Verification Fund
SELECT pg_temp.check('the fund holds collected seller fees plus protection fees, less refunds and penalty reclassification', ARRAY[
  $zz$(SELECT (s->>'balance_cents')::bigint = (SELECT sum(amount_cents) FROM verification_fund_ledger)
  AND (s->>'seller_fees_cents')::int=1000 AND (s->>'balance_cents')::bigint > 0 FROM verification_fund_summary() s)$zz$]);
SELECT pg_temp.check('an Admin cannot record a withdrawal', ARRAY[
  $zz$pg_temp.fails($q$SELECT verification_fund_record_outflow(pg_temp.u(2),'owner_withdrawal',100,'x','w1')$q$, '%only the Owner%')$zz$]);
SELECT pg_temp.check('the Owner cannot withdraw more than the fund holds', ARRAY[
  $zz$pg_temp.fails($q$SELECT verification_fund_record_outflow(pg_temp.u(1),'owner_withdrawal',99999999,'x','w1')$q$, '%holds less%')$zz$]);
CREATE TEMP TABLE f0 AS SELECT (verification_fund_summary()->>'balance_cents')::bigint b;
SELECT pg_temp.check('a provider bill and an Owner withdrawal are each recorded once', ARRAY[
  $zz$(SELECT (verification_fund_record_outflow(pg_temp.u(1),'provider_expense',150,'Identity check invoice','exp-1')->>'provider_expenses_cents')::int=150)$zz$,
  $zz$(SELECT (verification_fund_record_outflow(pg_temp.u(1),'owner_withdrawal',200,'Owner draw','w-1')->>'withdrawn_cents')::int=200)$zz$,
  $zz$(SELECT (verification_fund_record_outflow(pg_temp.u(1),'owner_withdrawal',200,'Owner draw','w-1')->>'balance_cents')::bigint = (SELECT b FROM f0) - 350)$zz$]);

-- ── Owner's switch-off rule: no new pickups, but one already paid can complete normally
INSERT INTO orders(id,seller_id,buyer_id,amount,shipping_amount,seller_payout_amount,payment_status,tracking_number,shipping_status,title)
VALUES (pg_temp.u(930),pg_temp.u(10),pg_temp.u(20),40,0,36,'paid',NULL,'pending_shipment','Paid before switch-off');
SELECT pg_temp.pb(pg_temp.u(930),4000,80,'v1_2026',now());
SELECT set_pickup_protection_settings(pg_temp.u(1),'{"enabled":false}','Owner switch-off rule rehearsal');
CREATE TEMP TABLE off_appointment AS SELECT pickup_propose_appointment(pg_temp.u(930),pg_temp.u(10),now()+interval '2 days',42.8864,-78.8784,'1 Test Plaza, Buffalo NY') id;
SELECT pg_temp.check('while off, an already-paid pickup can still propose and confirm its appointment', ARRAY[
  $zz$(SELECT id IS NOT NULL FROM off_appointment)$zz$,
  $zz$(SELECT (pickup_answer_appointment(id,pg_temp.u(20),true)->>'confirmed')::boolean FROM off_appointment)$zz$]);
SELECT pickup_record_liveness(pg_temp.u(930),pg_temp.u(10),'test','off-s');
SELECT pickup_record_liveness(pg_temp.u(930),pg_temp.u(20),'test','off-b');
UPDATE order_pickup_appointments SET starts_at=now()+interval '5 minutes' WHERE id=(SELECT id FROM off_appointment);
SELECT pg_temp.check('while off, the paid pickup still does live checks, releases the address and checks both people in', ARRAY[
  $zz$(SELECT pickup_live_checked(id,pg_temp.u(10)) AND pickup_live_checked(id,pg_temp.u(20)) FROM off_appointment)$zz$,
  $zz$(pickup_meeting_address(pg_temp.u(930),pg_temp.u(20))->>'available')::boolean$zz$,
  $zz$(pg_temp.arrive(pg_temp.u(930),pg_temp.u(10))->>'ok')::boolean$zz$,
  $zz$(pg_temp.arrive(pg_temp.u(930),pg_temp.u(20))->>'ok')::boolean$zz$]);
CREATE TEMP TABLE off_accept AS SELECT pickup_accept_item(pg_temp.u(930),pg_temp.u(20)) result;
SELECT pg_temp.check('while off, the buyer can accept and receive a fresh 15-minute code', ARRAY[
  $zz$(SELECT (result->>'ok')::boolean FROM off_accept)$zz$,
  $zz$(SELECT code_expires_at BETWEEN now()+interval '14 minutes' AND now()+interval '16 minutes' FROM order_pickup_handoffs WHERE order_id=pg_temp.u(930))$zz$,
  $zz$(SELECT code IS NOT NULL FROM pickup_handoff_status(pg_temp.u(20),ARRAY[pg_temp.u(930)]))$zz$]);
SELECT pg_temp.check('while off, the seller can complete the paid pickup and start the four-hour eligibility countdown', ARRAY[
  $zz$(SELECT (r->>'ok')::boolean AND NOT (r->>'already')::boolean FROM confirm_pickup_handoff(pg_temp.u(930),pg_temp.u(10),pg_temp.code(pg_temp.u(930))) r)$zz$,
  $zz$(SELECT o.status='delivered' AND h.picked_up_at IS NOT NULL AND o.payout_eligible_at BETWEEN now()+interval '3.9 hours' AND now()+interval '4.1 hours' FROM orders o JOIN order_pickup_handoffs h ON h.order_id=o.id WHERE o.id=pg_temp.u(930))$zz$]);
INSERT INTO orders(id,seller_id,buyer_id,amount,payment_status,tracking_number,shipping_status) VALUES (pg_temp.u(931),pg_temp.u(10),pg_temp.u(20),40,'paid',NULL,'pending_shipment');
SELECT pg_temp.check('while off, a new pickup still cannot start', ARRAY[
  $zz$pg_temp.fails($q$SELECT pg_temp.pb(pg_temp.u(931),4000,80,'v1_2026',now())$q$,'%switched off%')$zz$,
  $zz$NOT EXISTS (SELECT 1 FROM order_pickup_details WHERE order_id=pg_temp.u(931))$zz$]);

-- ── Owner settings of Dec 10 23:41 UTC: staff-approved extra reschedules and ID reverification
UPDATE pickup_protection_settings SET enabled = true;
SELECT pg_temp.ready(pg_temp.u(940), pg_temp.u(11), pg_temp.u(21), 6000);
UPDATE order_pickup_appointments SET starts_at = now()+interval '2 days' WHERE order_id=pg_temp.u(940) AND status='confirmed';
CREATE TEMP TABLE r1 AS SELECT pickup_propose_appointment(pg_temp.u(940),pg_temp.u(21),now()+interval '3 days') id;
SELECT pickup_answer_appointment(id,pg_temp.u(11),true,42.8864,-78.8784,'1 Test Plaza, Buffalo NY') FROM r1;
SELECT pg_temp.check('after the free reschedule, another is refused without staff approval', ARRAY[
  $zz$pg_temp.fails($q$SELECT pickup_propose_appointment(pg_temp.u(940),pg_temp.u(21),now()+interval '4 days')$q$, '%already used%')$zz$]);
SELECT pg_temp.check('only the Owner or an Admin can approve another reschedule, with a reason, and never their own', ARRAY[
  $zz$pg_temp.fails($q$SELECT pickup_grant_reschedule(pg_temp.u(30),pg_temp.u(940),pg_temp.u(21),'family emergency')$q$, '%only the Owner or an Admin%')$zz$,
  $zz$pg_temp.fails($q$SELECT pickup_grant_reschedule(pg_temp.u(21),pg_temp.u(940),pg_temp.u(21),'family emergency')$q$, '%only the Owner or an Admin%')$zz$,
  $zz$pg_temp.fails($q$SELECT pickup_grant_reschedule(pg_temp.u(2),pg_temp.u(940),pg_temp.u(21),'  ')$q$, '%reason is required%')$zz$,
  $zz$pg_temp.fails($q$SELECT pickup_grant_reschedule(pg_temp.u(2),pg_temp.u(940),pg_temp.u(30),'x')$q$, '%order not found%')$zz$]);
SELECT pg_temp.check('an Admin approves one more reschedule and it is recorded with the reason', ARRAY[
  $zz$pickup_grant_reschedule(pg_temp.u(2),pg_temp.u(940),pg_temp.u(21),'family emergency') IS NOT NULL$zz$,
  $zz$(SELECT count(*)=1 AND bool_and(granted_by=pg_temp.u(2) AND reason='family emergency' AND used_at IS NULL) FROM pickup_reschedule_grants WHERE order_id=pg_temp.u(940))$zz$,
  $zz$pg_temp.fails($q$SELECT pickup_grant_reschedule(pg_temp.u(2),pg_temp.u(940),pg_temp.u(21),'again')$q$, '%already waiting%')$zz$]);
CREATE TEMP TABLE r2 AS SELECT pickup_propose_appointment(pg_temp.u(940),pg_temp.u(21),now()+interval '4 days') id;
SELECT pg_temp.check('the approved reschedule moves the appointment and is used up, the free count stays at one', ARRAY[
  $zz$(SELECT (pickup_answer_appointment(id,pg_temp.u(11),true,42.8864,-78.8784,'1 Test Plaza, Buffalo NY')->>'confirmed')::boolean FROM r2)$zz$,
  $zz$(SELECT used_at IS NOT NULL FROM pickup_reschedule_grants WHERE order_id=pg_temp.u(940))$zz$,
  $zz$(SELECT buyer_reschedules=1 AND seller_reschedules=0 FROM order_pickup_details WHERE order_id=pg_temp.u(940))$zz$,
  $zz$pg_temp.fails($q$SELECT pickup_propose_appointment(pg_temp.u(940),pg_temp.u(21),now()+interval '5 days')$q$, '%already used%')$zz$]);
SELECT pg_temp.check('a staff approval never moves a pickup past its deadline', ARRAY[
  $zz$pickup_grant_reschedule(pg_temp.u(1),pg_temp.u(940),pg_temp.u(21),'weather') IS NOT NULL$zz$,
  $zz$pg_temp.fails($q$SELECT pickup_propose_appointment(pg_temp.u(940),pg_temp.u(21),now()+interval '9 days')$q$, '%before the deadline%')$zz$]);
UPDATE order_pickup_appointments SET starts_at = now()+interval '3 hours' WHERE order_id=pg_temp.u(940) AND status='confirmed';
SELECT pg_temp.check('short notice stays refused unless staff waived it for that approval', ARRAY[
  $zz$pg_temp.fails($q$SELECT pickup_propose_appointment(pg_temp.u(940),pg_temp.u(21),now()+interval '2 days')$q$, '%12 hours notice%')$zz$,
  $zz$pg_temp.fails($q$SELECT pickup_propose_appointment(pg_temp.u(940),pg_temp.u(11),now()+interval '2 days',42.8864,-78.8784,'x')$q$, '%12 hours notice%')$zz$,
  $zz$pickup_grant_reschedule(pg_temp.u(1),pg_temp.u(940),pg_temp.u(11),'car accident',true) IS NOT NULL$zz$,
  $zz$pickup_propose_appointment(pg_temp.u(940),pg_temp.u(11),now()+interval '2 days',42.8864,-78.8784,'1 Test Plaza, Buffalo NY') IS NOT NULL$zz$,
  $zz$(SELECT (pickup_answer_appointment(id,pg_temp.u(21),true)->>'confirmed')::boolean FROM order_pickup_appointments WHERE order_id=pg_temp.u(940) AND status='proposed')$zz$,
  $zz$(SELECT seller_reschedules=0 FROM order_pickup_details WHERE order_id=pg_temp.u(940))$zz$,
  $zz$(SELECT count(*)=1 FROM pickup_reschedule_grants WHERE order_id=pg_temp.u(940) AND user_id=pg_temp.u(11) AND used_at IS NOT NULL)$zz$]);

SELECT pg_temp.ready(pg_temp.u(941), pg_temp.u(12), pg_temp.u(22), 5000);
SELECT pg_temp.check('a valid earlier ID check is reused with no new check', ARRAY[
  $zz$pickup_identity_valid(pg_temp.u(22)) AND pickup_identity_reason(pg_temp.u(22)) IS NULL$zz$,
  $zz$pickup_identity_reason(pg_temp.u(24)) = 'not_verified'$zz$]);
SELECT pg_temp.check('requiring a new ID check is a staff decision with a reason', ARRAY[
  $zz$pg_temp.fails($q$SELECT pickup_require_reverification(pg_temp.u(30),pg_temp.u(22),'fraud_suspected','x')$q$, '%only the Owner or an Admin%')$zz$,
  $zz$pg_temp.fails($q$SELECT pickup_require_reverification(NULL,pg_temp.u(22),'revoked','x')$q$, '%only the Owner or an Admin%')$zz$,
  $zz$pg_temp.fails($q$SELECT pickup_require_reverification(pg_temp.u(2),pg_temp.u(22),'fraud_suspected','')$q$, '%reason is required%')$zz$,
  $zz$pg_temp.fails($q$SELECT pickup_require_reverification(pg_temp.u(2),pg_temp.u(22),'because','x')$q$, '%unknown reason%')$zz$]);
SELECT pg_temp.later(pg_temp.u(941), 1);
SELECT pg_temp.arrive(pg_temp.u(941), pg_temp.u(12)); SELECT pg_temp.arrive(pg_temp.u(941), pg_temp.u(22));
SELECT pg_temp.check('suspected fraud stops the ID counting at once: no handover, no new pickup, no address', ARRAY[
  $zz$NOT (pickup_require_reverification(pg_temp.u(2),pg_temp.u(22),'fraud_suspected','document mismatch reported')->>'valid')::boolean$zz$,
  $zz$pickup_identity_reason(pg_temp.u(22)) = 'fraud_suspected'$zz$,
  $zz$(SELECT r->>'reason'='not_ready' AND r->'missing' ? 'identity' FROM pickup_accept_item(pg_temp.u(941),pg_temp.u(22)) r)$zz$,
  $zz$(pickup_meeting_address(pg_temp.u(941),pg_temp.u(22))->>'reason')='identity_required'$zz$,
  $zz$(SELECT count(*)=1 FROM pickup_identity_events WHERE user_id=pg_temp.u(22) AND kind='fraud_suspected' AND actor=pg_temp.u(2))$zz$]);
INSERT INTO orders(id,seller_id,buyer_id,amount,payment_status,tracking_number,shipping_status) VALUES (pg_temp.u(942),pg_temp.u(12),pg_temp.u(22),40,'paid',NULL,'pending_shipment');
SELECT pg_temp.check('a member who must verify again cannot start a new pickup', ARRAY[
  $zz$pg_temp.fails($q$SELECT pg_temp.pb(pg_temp.u(942),4000,80,'v1_2026',now())$q$,'%identity verification is required%')$zz$]);
SELECT pg_temp.check('a new provider pass restores the member, and an already-expired document is not accepted', ARRAY[
  $zz$pg_temp.fails($q$SELECT pickup_identity_verified(pg_temp.u(22),current_date - 1,'test','ref-1')$q$, '%expired%')$zz$,
  $zz$pg_temp.fails($q$SELECT pickup_identity_verified(pg_temp.u(22),current_date + 400,'','')$q$, '%provider result%')$zz$,
  $zz$(pickup_identity_verified(pg_temp.u(22),current_date + 400,'test','ref-2')->>'valid')::boolean$zz$,
  $zz$(pickup_accept_item(pg_temp.u(941),pg_temp.u(22))->>'ok')::boolean$zz$]);
UPDATE pickup_identity_status SET document_expires_on = current_date - 1 WHERE user_id = pg_temp.u(22);
SELECT pg_temp.check('when the document expires the ID stops counting until a new check', ARRAY[
  $zz$NOT pickup_identity_valid(pg_temp.u(22)) AND pickup_identity_reason(pg_temp.u(22)) = 'expired'$zz$,
  $zz$(SELECT code IS NULL FROM pickup_handoff_status(pg_temp.u(22), ARRAY[pg_temp.u(941)]))$zz$,
  $zz$(SELECT r->>'reason'='not_ready' AND r->'missing' ? 'identity' FROM confirm_pickup_handoff(pg_temp.u(941),pg_temp.u(12),pg_temp.code(pg_temp.u(941))) r)$zz$]);
SELECT pg_temp.check('a change of identity details reported by the server requires a new check; revocation too', ARRAY[
  $zz$NOT (pickup_require_reverification(NULL,pg_temp.u(12),'identity_changed',NULL)->>'valid')::boolean$zz$,
  $zz$pickup_identity_reason(pg_temp.u(12)) = 'identity_changed'$zz$,
  $zz$NOT (pickup_require_reverification(pg_temp.u(1),pg_temp.u(13),'revoked','provider withdrew the result')->>'valid')::boolean$zz$,
  $zz$pickup_identity_reason(pg_temp.u(13)) = 'revoked'$zz$]);
SELECT pg_temp.check('the identity history is permanent and no browser role can read or change any of it', ARRAY[
  $zz$pg_temp.fails($q$UPDATE pickup_identity_events SET note='x'$q$, '%permanent%')$zz$,
  $zz$pg_temp.fails($q$DELETE FROM pickup_identity_events$q$, '%permanent%')$zz$,
  $zz$NOT has_table_privilege('authenticated','pickup_identity_status','SELECT') AND NOT has_table_privilege('anon','pickup_reschedule_grants','SELECT')$zz$,
  $zz$NOT has_function_privilege('authenticated','pickup_grant_reschedule(uuid,uuid,uuid,text,boolean)','EXECUTE') AND NOT has_function_privilege('authenticated','pickup_identity_verified(uuid,date,text,text)','EXECUTE') AND NOT has_function_privilege('anon','pickup_require_reverification(uuid,uuid,text,text)','EXECUTE')$zz$]);
UPDATE pickup_protection_settings SET enabled = false;

-- ── Pickup places, listing options, Explore Nearby and the fixed, taxed meeting place
UPDATE pickup_protection_settings SET enabled = true;
INSERT INTO profiles(id) VALUES (pg_temp.u(50)),(pg_temp.u(51)); UPDATE profiles SET id_status='approved' WHERE id IN (pg_temp.u(50),pg_temp.u(51));
INSERT INTO listings(id,seller_id,title) VALUES (pg_temp.u(600),pg_temp.u(50),'Pickup only'),(pg_temp.u(601),pg_temp.u(50),'Ship or pickup'),(pg_temp.u(602),pg_temp.u(51),'Other seller'),(pg_temp.u(603),pg_temp.u(24),'Unverified seller');
SELECT pg_temp.check('a pickup place needs a US address, a ZIP, a map position and a public area that hides the address', ARRAY[
  $zz$pg_temp.fails($q$SELECT pickup_place_save(pg_temp.u(50),NULL,'Shop','5 King St','Toronto','ON','M5H','CA',43.65,-79.38,'Downtown Toronto')$q$, '%United States only%')$zz$,
  $zz$pg_temp.fails($q$SELECT pickup_place_save(pg_temp.u(50),NULL,'Shop','77 Elm Street','Buffalo','NY','1420','US',42.90,-78.87,'North Buffalo, NY')$q$, '%ZIP code%')$zz$,
  $zz$pg_temp.fails($q$SELECT pickup_place_save(pg_temp.u(50),NULL,'Shop','77 Elm Street','Buffalo','NY','14216','US',NULL,NULL,'North Buffalo, NY')$q$, '%map position%')$zz$,
  $zz$pg_temp.fails($q$SELECT pickup_place_save(pg_temp.u(50),NULL,'Shop','77 Elm Street','Buffalo','NY','14216','US',42.90,-78.87,'Near 77 Elm Street')$q$, '%must not contain the address%')$zz$]);
CREATE TEMP TABLE pl AS SELECT pickup_place_save(pg_temp.u(50),NULL,'Shop','77 Elm Street','Buffalo','NY','14216','US',42.9000,-78.8700,'North Buffalo, NY') id;
SELECT pg_temp.check('another seller cannot edit, use or remove the place', ARRAY[
  $zz$pg_temp.fails(format($q$SELECT pickup_place_save(pg_temp.u(51),%L,'x','1 A St','Buffalo','NY','14216','US',42.9,-78.87,'North Buffalo, NY')$q$, (SELECT id FROM pl)), '%place not found%')$zz$,
  $zz$pg_temp.fails(format($q$SELECT pickup_listing_set(pg_temp.u(51),pg_temp.u(602),'both',%L)$q$, (SELECT id FROM pl)), '%one of your pickup places%')$zz$,
  $zz$pg_temp.fails(format($q$SELECT pickup_place_archive(pg_temp.u(51),%L)$q$, (SELECT id FROM pl)), '%place not found%')$zz$]);
SELECT pg_temp.check('a seller sets pickup only on their own listing, and only with a valid ID', ARRAY[
  $zz$pg_temp.fails(format($q$SELECT pickup_listing_set(pg_temp.u(50),pg_temp.u(602),'both',%L)$q$, (SELECT id FROM pl)), '%listing not found%')$zz$,
  $zz$pg_temp.fails(format($q$SELECT pickup_listing_set(pg_temp.u(24),pg_temp.u(603),'pickup',%L)$q$, (SELECT id FROM pl)), '%identity verification is required%')$zz$,
  $zz$pg_temp.fails($q$SELECT pickup_listing_set(pg_temp.u(50),pg_temp.u(600),'collect',NULL)$q$, '%shipping, pickup or both%')$zz$,
  $zz$(SELECT pickup_listing_set(pg_temp.u(50),pg_temp.u(600),'pickup',id)->>'mode'='pickup' FROM pl)$zz$,
  $zz$(SELECT pickup_listing_set(pg_temp.u(50),pg_temp.u(601),'both',id)->>'mode'='both' FROM pl)$zz$]);
SELECT pg_temp.check('shoppers learn the mode and the public area only: never the address or the map position', ARRAY[
  $zz$(SELECT count(*)=2 AND bool_and(area_label='North Buffalo, NY') FROM pickup_listing_public(ARRAY[pg_temp.u(600),pg_temp.u(601),pg_temp.u(602)]))$zz$,
  $zz$(SELECT bool_and(to_jsonb(x)::text NOT LIKE '%Elm%' AND to_jsonb(x)::text NOT LIKE '%42.9%' AND to_jsonb(x)::text NOT LIKE '%78.87%') FROM pickup_listing_public(ARRAY[pg_temp.u(600),pg_temp.u(601)]) x)$zz$,
  $zz$(SELECT bool_and(to_jsonb(x)::text NOT LIKE '%Elm%' AND to_jsonb(x)::text NOT LIKE '%42.9%' AND to_jsonb(x)::text NOT LIKE '%78.87%') FROM pickup_nearby(42.92,-78.87,25) x)$zz$]);
SELECT pg_temp.check('Explore Nearby finds pickups inside the chosen distance, in whole miles, and nothing beyond it', ARRAY[
  $zz$(SELECT count(*)=2 AND bool_and(distance_miles=2) FROM pickup_nearby(42.92,-78.87,25) WHERE listing_id IN (pg_temp.u(600),pg_temp.u(601)))$zz$,
  $zz$(SELECT bool_and(distance_miles=1) FROM pickup_nearby(42.9001,-78.8701,25) WHERE listing_id IN (pg_temp.u(600),pg_temp.u(601)))$zz$,
  $zz$NOT EXISTS (SELECT 1 FROM pickup_nearby(43.80,-78.87,25) WHERE listing_id IN (pg_temp.u(600),pg_temp.u(601)))$zz$,
  $zz$NOT EXISTS (SELECT 1 FROM pickup_nearby(NULL,NULL,25))$zz$,
  $zz$(SELECT count(*)=1 FROM pickup_nearby(42.92,-78.87,25,1,0))$zz$]);
SELECT pg_temp.check('a seller who must verify their ID again disappears from Explore Nearby until they do', ARRAY[
  $zz$NOT (pickup_require_reverification(pg_temp.u(2),pg_temp.u(50),'fraud_suspected','test')->>'valid')::boolean$zz$,
  $zz$NOT EXISTS (SELECT 1 FROM pickup_nearby(42.92,-78.87,25) WHERE listing_id IN (pg_temp.u(600),pg_temp.u(601)))$zz$,
  $zz$NOT EXISTS (SELECT 1 FROM pickup_listing_public(ARRAY[pg_temp.u(600)]))$zz$,
  $zz$(pickup_identity_verified(pg_temp.u(50),current_date+900,'test','ref-50')->>'valid')::boolean$zz$,
  $zz$(SELECT count(*)=2 FROM pickup_nearby(42.92,-78.87,25) WHERE listing_id IN (pg_temp.u(600),pg_temp.u(601)))$zz$]);
-- city and ZIP search (public reference data)
INSERT INTO pickup_area_lookup(kind,code,name,state,latitude,longitude,search_key) VALUES
 ('zip','14216','14216',NULL,42.9497,-78.8605,'14216'),('zip','14217','14217',NULL,42.9719,-78.8769,'14217'),('zip','90210','90210',NULL,34.1030,-118.4105,'90210'),
 ('city',NULL,'Buffalo','NY',42.8925,-78.8597,'buffalo'),('city',NULL,'Buffalo','MN',45.1795,-93.8747,'buffalo'),('city',NULL,'Buffalo Grove','IL',42.1675,-87.9615,'buffalo grove'),
 ('city',NULL,'New York','NY',40.6635,-73.9387,'new york');
UPDATE pickup_area_lookup SET weight = 104000000 WHERE name='Buffalo' AND state='NY';
SELECT pg_temp.check('a shopper can search by ZIP code or by city, with or without a state', ARRAY[
  $zz$(SELECT count(*)=1 AND bool_and(label='ZIP 14216' AND latitude=42.9497) FROM pickup_area_find('14216'))$zz$,
  $zz$(SELECT count(*)=1 FROM pickup_area_find(' 14216-1234 '))$zz$,
  $zz$(SELECT count(*)=2 FROM pickup_area_find('1421'))$zz$,
  $zz$(SELECT count(*)=3 FROM pickup_area_find('buffalo'))$zz$,
  $zz$(SELECT label FROM pickup_area_find('Buffalo') LIMIT 1)='Buffalo, NY'$zz$,
  $zz$(SELECT count(*)=1 AND bool_and(label='Buffalo, NY') FROM pickup_area_find('Buffalo, NY'))$zz$,
  $zz$(SELECT count(*)=1 AND bool_and(label='Buffalo, NY') FROM pickup_area_find('buffalo ny'))$zz$,
  $zz$(SELECT count(*)=1 AND bool_and(label='New York, NY') FROM pickup_area_find('new york'))$zz$,
  $zz$(SELECT count(*)=1 AND bool_and(label='Buffalo Grove, IL') FROM pickup_area_find('buffalo gr'))$zz$]);
SELECT pg_temp.check('an empty, one-letter, wildcard or unknown search finds nothing', ARRAY[
  $zz$NOT EXISTS (SELECT 1 FROM pickup_area_find(''))$zz$, $zz$NOT EXISTS (SELECT 1 FROM pickup_area_find(NULL))$zz$,
  $zz$NOT EXISTS (SELECT 1 FROM pickup_area_find('b'))$zz$, $zz$NOT EXISTS (SELECT 1 FROM pickup_area_find('%%'))$zz$,
  $zz$NOT EXISTS (SELECT 1 FROM pickup_area_find('zzzz'))$zz$, $zz$NOT EXISTS (SELECT 1 FROM pickup_area_find('00000'))$zz$]);
SELECT pg_temp.check('a city search leads to the same nearby results as standing there, and never shows an address', ARRAY[
  $zz$(SELECT count(*)=2 FROM pickup_area_find('Buffalo, NY') a, LATERAL pickup_nearby(a.latitude,a.longitude,25) n WHERE n.listing_id IN (pg_temp.u(600),pg_temp.u(601)))$zz$,
  $zz$NOT EXISTS (SELECT 1 FROM pickup_area_find('90210') a, LATERAL pickup_nearby(a.latitude,a.longitude,100) n)$zz$,
  $zz$NOT has_table_privilege('anon','pickup_area_lookup','SELECT') AND NOT has_table_privilege('authenticated','pickup_area_lookup','INSERT') AND NOT has_function_privilege('anon','pickup_area_find(text)','EXECUTE')$zz$]);
-- the fixed, taxed place
INSERT INTO orders(id,seller_id,buyer_id,amount,payment_status,tracking_number,shipping_status,title) VALUES
 (pg_temp.u(610),pg_temp.u(50),pg_temp.u(21),40,'awaiting_payment',NULL,'pending_shipment','Pickup only'),
 (pg_temp.u(611),pg_temp.u(50),pg_temp.u(21),40,'paid',NULL,'pending_shipment','No place fixed');
SELECT pg_temp.check('the server-only tax place carries the full address for the tax service', ARRAY[
  $zz$(SELECT r->>'address'='77 Elm Street' AND r->>'postal_code'='14216' AND r->>'state'='NY' FROM pickup_listing_tax_place(pg_temp.u(600)) r)$zz$,
  $zz$pickup_listing_tax_place(pg_temp.u(602)) IS NULL$zz$]);
SELECT pg_temp.check('pickup tax is accepted only as the tax service''s answer for the exact address, never an estimate', ARRAY[
  $zz$pg_temp.fails(format($q$SELECT pickup_lock_place(pg_temp.u(610),%L,350,'state_table','x','US-NY')$q$, (SELECT id FROM pl)), '%must come from the tax service%')$zz$,
  $zz$pg_temp.fails(format($q$SELECT pickup_lock_place(pg_temp.u(610),%L,350,'stripe_tax','','US-NY')$q$, (SELECT id FROM pl)), '%must come from the tax service%')$zz$,
  $zz$pg_temp.fails(format($q$SELECT pickup_lock_place(pg_temp.u(610),%L,NULL,'stripe_tax','taxcalc_1','US-NY')$q$, (SELECT id FROM pl)), '%must come from the tax service%')$zz$,
  $zz$pg_temp.fails($q$SELECT pickup_lock_place(pg_temp.u(610),pg_temp.place(pg_temp.u(10)),350,'stripe_tax','taxcalc_1','US-NY')$q$, '%does not belong to this seller%')$zz$]);
SELECT pg_temp.check('before payment the place and tax can be fixed and corrected; a repeat changes nothing', ARRAY[
  $zz$(SELECT NOT (pickup_lock_place(pg_temp.u(610),id,350,'stripe_tax','taxcalc_1','US-NY')->>'already')::boolean FROM pl)$zz$,
  $zz$(SELECT (pickup_lock_place(pg_temp.u(610),id,350,'stripe_tax','taxcalc_1','US-NY')->>'already')::boolean FROM pl)$zz$,
  $zz$(SELECT NOT (pickup_lock_place(pg_temp.u(610),id,353,'stripe_tax','taxcalc_2','US-NY')->>'already')::boolean FROM pl)$zz$,
  $zz$(SELECT count(*)=1 AND bool_and(tax_cents=353 AND tax_reference='taxcalc_2' AND address='77 Elm Street') FROM order_pickup_places WHERE order_id=pg_temp.u(610))$zz$]);
SELECT pg_temp.check('a paid pickup cannot start unless its place and tax were fixed before payment', ARRAY[
  $zz$pg_temp.fails($q$SELECT pickup_begin(pg_temp.u(611),4000,80,'v1_2026',now())$q$, '%not fixed before payment%')$zz$,
  $zz$NOT EXISTS (SELECT 1 FROM order_pickup_details WHERE order_id=pg_temp.u(611))$zz$]);
UPDATE orders SET payment_status='paid' WHERE id=pg_temp.u(610);
SELECT pickup_begin(pg_temp.u(610),4000,80,'v1_2026',now());
SELECT pg_temp.check('after payment the place and its tax cannot be changed', ARRAY[
  $zz$pg_temp.fails(format($q$SELECT pickup_lock_place(pg_temp.u(610),%L,0,'stripe_tax','taxcalc_3','US-PA')$q$, (SELECT id FROM pl)), '%fixed when the order was paid%')$zz$,
  $zz$(SELECT tax_cents=353 AND tax_reference='taxcalc_2' FROM order_pickup_places WHERE order_id=pg_temp.u(610))$zz$]);
SELECT pickup_place_save(pg_temp.u(50),(SELECT id FROM pl),'Shop','900 Moved Avenue','Erie','PA','16501','US',42.1292,-80.0851,'Downtown Erie, PA');
CREATE TEMP TABLE a610 AS SELECT pickup_propose_appointment(pg_temp.u(610),pg_temp.u(50),now()+interval '2 days') id;
SELECT pg_temp.check('the seller editing their saved place later does not move a paid order: same address, same tax', ARRAY[
  $zz$(SELECT address='77 Elm Street, Buffalo NY 14216' AND latitude=42.9 AND longitude=-78.87 FROM order_pickup_appointments WHERE id=(SELECT id FROM a610))$zz$,
  $zz$pg_temp.fails($q$SELECT pickup_propose_appointment(pg_temp.u(610),pg_temp.u(50),now()+interval '3 days',42.1292,-80.0851,'900 Moved Avenue')$q$, '%fixed when the order was paid%')$zz$,
  $zz$(SELECT state='NY' AND postal_code='14216' AND tax_cents=353 FROM order_pickup_places WHERE order_id=pg_temp.u(610))$zz$,
  $zz$(SELECT bool_and(area_label='Downtown Erie, PA') FROM pickup_listing_public(ARRAY[pg_temp.u(600),pg_temp.u(601)]))$zz$]);
SELECT pg_temp.check('a place cannot be removed while pickup-only listings use it; removing it turns ship-or-pickup listings into shipping', ARRAY[
  $zz$pg_temp.fails(format($q$SELECT pickup_place_archive(pg_temp.u(50),%L)$q$, (SELECT id FROM pl)), '%pickup-only listings still use this place%')$zz$,
  $zz$(pickup_listing_set(pg_temp.u(50),pg_temp.u(600),'shipping',NULL)->>'mode')='shipping'$zz$,
  $zz$(SELECT (pickup_place_archive(pg_temp.u(50),id)->>'listings_changed')::int=1 FROM pl)$zz$,
  $zz$NOT EXISTS (SELECT 1 FROM pickup_listing_public(ARRAY[pg_temp.u(600),pg_temp.u(601)]))$zz$,
  $zz$(SELECT address='77 Elm Street' FROM order_pickup_places WHERE order_id=pg_temp.u(610))$zz$]);
SELECT pg_temp.check('no browser role can read a place, a listing option or a fixed place, or run any of these steps', ARRAY[
  $zz$NOT has_table_privilege('authenticated','pickup_places','SELECT') AND NOT has_table_privilege('anon','pickup_places','SELECT') AND NOT has_table_privilege('authenticated','order_pickup_places','SELECT') AND NOT has_table_privilege('anon','listing_pickup_options','SELECT')$zz$,
  $zz$NOT has_function_privilege('anon','pickup_nearby(double precision,double precision,integer,integer,integer)','EXECUTE') AND NOT has_function_privilege('authenticated','pickup_listing_tax_place(uuid)','EXECUTE') AND NOT has_function_privilege('authenticated','pickup_lock_place(uuid,uuid,bigint,text,text,text)','EXECUTE')$zz$]);
UPDATE pickup_protection_settings SET enabled = false;
SELECT pg_temp.check('while the programme is off: no pickup listing can be set, nothing shows nearby, shipping stays possible', ARRAY[
  $zz$pg_temp.fails($q$SELECT pickup_listing_set(pg_temp.u(51),pg_temp.u(602),'both',pg_temp.place(pg_temp.u(51)))$q$, '%switched off%')$zz$,
  $zz$NOT EXISTS (SELECT 1 FROM pickup_nearby(42.92,-78.87,100))$zz$,
  $zz$pg_temp.fails($q$SELECT pickup_lock_place(pg_temp.u(611),pg_temp.place(pg_temp.u(50)),1,'stripe_tax','t','US-NY')$q$, '%switched off%')$zz$,
  $zz$(pickup_listing_set(pg_temp.u(51),pg_temp.u(602),'shipping',NULL)->>'mode')='shipping'$zz$]);

-- ── Reminders and the overdue sweep (scheduled; repeat-safe; never decide fault or money)
UPDATE pickup_protection_settings SET enabled = true;
INSERT INTO profiles(id) VALUES (pg_temp.u(60)),(pg_temp.u(61)); UPDATE profiles SET id_status='approved' WHERE id IN (pg_temp.u(60),pg_temp.u(61));
CREATE FUNCTION pg_temp.sent(_o uuid, _kind text) RETURNS bigint LANGUAGE sql AS $$ SELECT count(*) FROM pickup_notices_sent WHERE order_id=_o AND kind=_kind $$;
SELECT pg_temp.ready(pg_temp.u(970), pg_temp.u(60), pg_temp.u(61), 5000);
UPDATE order_pickup_appointments SET starts_at = now()+interval '20 hours' WHERE order_id=pg_temp.u(970) AND status='confirmed';
SELECT pickup_send_due_reminders();
SELECT pg_temp.check('the 24-hour reminder goes to both people once, however often the job runs', ARRAY[
  $zz$pg_temp.sent(pg_temp.u(970),'24h')=2 AND pg_temp.sent(pg_temp.u(970),'1h')=0 AND pg_temp.sent(pg_temp.u(970),'address')=0$zz$,
  $zz$(pickup_send_due_reminders()->>'sent')::int >= 0 AND pg_temp.sent(pg_temp.u(970),'24h')=2$zz$]);
UPDATE order_pickup_appointments SET starts_at = now()+interval '40 minutes' WHERE order_id=pg_temp.u(970) AND status='confirmed';
SELECT pickup_send_due_reminders(); SELECT pickup_send_due_reminders();
SELECT pg_temp.check('the 1-hour reminder goes out once, and the address notice waits for the last 10 minutes', ARRAY[
  $zz$pg_temp.sent(pg_temp.u(970),'1h')=2 AND pg_temp.sent(pg_temp.u(970),'address')=0$zz$]);
UPDATE order_pickup_appointments SET starts_at = now()+interval '5 minutes' WHERE order_id=pg_temp.u(970) AND status='confirmed';
SELECT pickup_send_due_reminders(); SELECT pickup_send_due_reminders();
SELECT pg_temp.check('inside 10 minutes, with both live checks done, each person is told the address is available, once', ARRAY[
  $zz$pg_temp.sent(pg_temp.u(970),'address')=2$zz$]);
SELECT pg_temp.later(pg_temp.u(970), 2); SELECT pg_temp.arrive(pg_temp.u(970), pg_temp.u(61));
SELECT pickup_send_due_reminders(); SELECT pickup_send_due_reminders();
SELECT pg_temp.check('someone waiting alone gets one safety notice; the absent person gets no fault, case or strike from it', ARRAY[
  $zz$(SELECT count(*)=1 AND bool_and(user_id=pg_temp.u(61)) FROM pickup_notices_sent WHERE order_id=pg_temp.u(970) AND kind='waiting')$zz$,
  $zz$NOT EXISTS (SELECT 1 FROM order_pickup_cases WHERE order_id=pg_temp.u(970)) AND NOT EXISTS (SELECT 1 FROM pickup_strikes WHERE order_id=pg_temp.u(970)) AND NOT EXISTS (SELECT 1 FROM pickup_penalties WHERE order_id=pg_temp.u(970))$zz$]);
-- a pickup with no agreed time, close to its last day
INSERT INTO orders(id,seller_id,buyer_id,amount,tracking_number,shipping_status,title) VALUES (pg_temp.u(971),pg_temp.u(60),pg_temp.u(61),30,NULL,'pending_shipment','Unscheduled');
SELECT pg_temp.pb(pg_temp.u(971),3000,60,'v1_2026',now());
CREATE TEMP TABLE p971 AS SELECT pickup_propose_appointment(pg_temp.u(971),pg_temp.u(61),now()+interval '1 day') id;
UPDATE order_pickup_details SET deadline_at = now()+interval '30 hours' WHERE order_id=pg_temp.u(971);
SELECT pickup_send_due_reminders(); SELECT pickup_send_due_reminders();
SELECT pg_temp.check('with 48 hours left and no agreed time, both people are reminded once', ARRAY[$zz$pg_temp.sent(pg_temp.u(971),'deadline')=2$zz$]);
UPDATE order_pickup_appointments SET starts_at = now()-interval '1 minute' WHERE id=(SELECT id FROM p971);
UPDATE order_pickup_details SET deadline_at = now()-interval '1 hour' WHERE order_id=pg_temp.u(971);
CREATE TEMP TABLE sw1 AS SELECT pickup_sweep_overdue() r;
SELECT pg_temp.check('a proposal whose time passed is closed, and a pickup past its last day is flagged to staff once, nothing more', ARRAY[
  $zz$(SELECT status='expired' FROM order_pickup_appointments WHERE id=(SELECT id FROM p971))$zz$,
  $zz$(SELECT (r->>'overdue_flagged')::int=1 FROM sw1) AND (pickup_sweep_overdue()->>'overdue_flagged')::int=0$zz$,
  $zz$(SELECT cancelled_at IS NULL AND hold_reason IS NULL FROM order_pickup_details WHERE order_id=pg_temp.u(971))$zz$,
  $zz$NOT EXISTS (SELECT 1 FROM pickup_penalties WHERE order_id=pg_temp.u(971)) AND NOT EXISTS (SELECT 1 FROM order_pickup_cases WHERE order_id=pg_temp.u(971))$zz$]);
-- an appointment nobody attended
SELECT pg_temp.ready(pg_temp.u(972), pg_temp.u(60), pg_temp.u(61), 5000);
SELECT pg_temp.later(pg_temp.u(972), 60*26);
CREATE TEMP TABLE sw2 AS SELECT pickup_sweep_overdue() r;
SELECT pg_temp.check('an appointment nobody attended is closed a day later with no fault: both are asked to rebook, staff are told once', ARRAY[
  $zz$(SELECT (r->>'appointments_missed')::int=1 FROM sw2) AND (pickup_sweep_overdue()->>'appointments_missed')::int=0$zz$,
  $zz$pg_temp.sent(pg_temp.u(972),'missed')=3$zz$,
  $zz$NOT EXISTS (SELECT 1 FROM pickup_strikes WHERE order_id=pg_temp.u(972)) AND NOT EXISTS (SELECT 1 FROM pickup_penalties WHERE order_id=pg_temp.u(972)) AND NOT EXISTS (SELECT 1 FROM order_pickup_cases WHERE order_id=pg_temp.u(972))$zz$,
  $zz$pickup_propose_appointment(pg_temp.u(972),pg_temp.u(61),now()+interval '1 day') IS NOT NULL$zz$]);
SELECT pg_temp.check('the sweep leaves an appointment alone when someone did arrive (a report or handover may still follow)', ARRAY[
  $zz$(SELECT status='confirmed' FROM order_pickup_appointments WHERE order_id=pg_temp.u(970) AND status IN ('confirmed','expired'))$zz$]);
SELECT pg_temp.check('no browser role can run the reminder or sweep steps or read what was sent', ARRAY[
  $zz$NOT has_function_privilege('authenticated','pickup_send_due_reminders()','EXECUTE') AND NOT has_function_privilege('anon','pickup_sweep_overdue()','EXECUTE') AND NOT has_table_privilege('authenticated','pickup_notices_sent','SELECT')$zz$]);
UPDATE pickup_protection_settings SET enabled = false;

-- ── Seller debt and withdrawals: available earnings go to the debt first; no withdrawal while anything is owed
UPDATE pickup_protection_settings SET enabled = true;
INSERT INTO profiles(id) VALUES (pg_temp.u(80)),(pg_temp.u(81));
CREATE FUNCTION pg_temp.delivered(_s uuid, _b uuid, _n int) RETURNS void LANGUAGE plpgsql AS $$
DECLARE o uuid; i int; BEGIN FOR i IN 1.._n LOOP
  INSERT INTO orders(seller_id,buyer_id,created_at,tracking_number,seller_payout_amount) VALUES (_s,_b,now()-interval '20 days'*i,'9400222222222222'||lpad((random()*999999)::int::text,6,'0'),100) RETURNING id INTO o;
  PERFORM set_order_shipping_status(o,'in_transit','shippo_webhook');
  UPDATE orders SET first_scan_at = now()-interval '3 days' WHERE id=o;
  PERFORM set_order_shipping_status(o,'delivered','shippo_webhook');
  UPDATE orders SET payout_eligible_at = now()-interval '1 minute' WHERE id=o;
END LOOP; END $$;
CREATE FUNCTION pg_temp.avail(_s uuid) RETURNS bigint LANGUAGE sql AS $$ SELECT COALESCE((SELECT available_cents FROM v_seller_available_balance WHERE seller_id=_s),0) $$;
SELECT pg_temp.delivered(pg_temp.u(80), pg_temp.u(81), 3);
SELECT pg_temp.check('a seller with no debt withdraws exactly as today', ARRAY[
  $zz$pg_temp.avail(pg_temp.u(80)) = 3000$zz$,
  $zz$(pickup_settle_debt_from_available(pg_temp.u(80),'k0')->>'recovered_cents')::int = 0$zz$,
  $zz$pg_temp.fails($q$INSERT INTO payout_requests(user_id,amount_cents) VALUES (pg_temp.u(80),3001)$q$, '%exceeds available balance%')$zz$]);
INSERT INTO payout_requests(user_id,amount_cents) VALUES (pg_temp.u(80),1000);
SELECT seller_debt_add(pg_temp.u(80),'commission',2500,NULL,NULL,'debt-80-a');
SELECT pg_temp.check('once the seller owes PullBid Live, a new withdrawal is refused with a plain reason', ARRAY[
  $zz$pg_temp.fails($q$INSERT INTO payout_requests(user_id,amount_cents) VALUES (pg_temp.u(80),500)$q$, '%Withdrawals are paused until the amount you owe%')$zz$,
  $zz$(SELECT count(*)=1 FROM payout_requests WHERE user_id=pg_temp.u(80))$zz$]);
CREATE TEMP TABLE s80 AS SELECT pickup_settle_debt_from_available(pg_temp.u(80),'k1') r;
SELECT pg_temp.check('available earnings go to the debt, except money already promised to a withdrawal in progress', ARRAY[
  $zz$(SELECT (r->>'recovered_cents')::int = 2000 AND (r->>'debt_left_cents')::int = 500 FROM s80)$zz$,
  $zz$pg_temp.avail(pg_temp.u(80)) = 1000$zz$,
  $zz$(SELECT sum(payout_paid_amount_cents) = 2000 FROM orders WHERE seller_id=pg_temp.u(80))$zz$,
  $zz$(SELECT sum(amount_cents) = 2000 FROM payout_ledger_events WHERE seller_id=pg_temp.u(80) AND event='payout_allocated' AND reason='seller_debt_recovered')$zz$,
  $zz$(SELECT sum(amount_cents) = 2000 FROM seller_debt_recoveries WHERE seller_id=pg_temp.u(80))$zz$]);
SELECT pg_temp.check('the same recovery asked for again takes nothing more', ARRAY[
  $zz$(pickup_settle_debt_from_available(pg_temp.u(80),'k1')->>'debt_left_cents')::int = 500$zz$,
  $zz$(SELECT sum(payout_paid_amount_cents) = 2000 FROM orders WHERE seller_id=pg_temp.u(80)) AND pg_temp.avail(pg_temp.u(80)) = 1000$zz$,
  $zz$(pickup_settle_debt_from_available(pg_temp.u(80),'k2')->>'recovered_cents')::int = 0$zz$,
  $zz$seller_debt_balance(pg_temp.u(80)) = 500$zz$]);
UPDATE payout_requests SET status='completed' WHERE user_id=pg_temp.u(80);
SELECT allocate_payout_to_orders(pg_temp.u(80), 1000);
SELECT pg_temp.delivered(pg_temp.u(80), pg_temp.u(81), 1);
CREATE TEMP TABLE sw80 AS SELECT pickup_recover_debts_due() r;
SELECT pg_temp.check('the scheduled recovery clears the rest from new earnings, and the seller can withdraw what is left, no more', ARRAY[
  $zz$(SELECT (r->>'recovered_cents')::int = 500 FROM sw80)$zz$,
  $zz$seller_debt_balance(pg_temp.u(80)) = 0 AND seller_withdrawal_allowed(pg_temp.u(80))$zz$,
  $zz$pg_temp.avail(pg_temp.u(80)) = 500$zz$,
  $zz$pg_temp.fails($q$INSERT INTO payout_requests(user_id,amount_cents) VALUES (pg_temp.u(80),501)$q$, '%exceeds available balance%')$zz$,
  $zz$(SELECT bool_and(recovered_cents = amount_cents) FROM seller_debts WHERE seller_id=pg_temp.u(80))$zz$,
  $zz$(SELECT sum(amount_cents) FROM seller_debt_recoveries WHERE seller_id=pg_temp.u(80)) = (SELECT sum(amount_cents) FROM payout_ledger_events WHERE seller_id=pg_temp.u(80) AND reason='seller_debt_recovered')$zz$]);
INSERT INTO payout_requests(user_id,amount_cents) VALUES (pg_temp.u(80),500);
SELECT pg_temp.check('earnings paid out plus earnings applied to debt never exceed what the tier released', ARRAY[
  $zz$(SELECT sum(payout_paid_amount_cents) = 3500 AND bool_and(payout_paid_amount_cents <= floor(seller_payout_amount * seller_release_pct(pg_temp.u(80)))) FROM orders WHERE seller_id=pg_temp.u(80))$zz$]);
SELECT pg_temp.delivered(pg_temp.u(81), pg_temp.u(80), 2);
SELECT seller_debt_add(pg_temp.u(81),'commission',1500,NULL,NULL,'debt-81-a');
CREATE TEMP TABLE held81 AS SELECT id FROM orders WHERE seller_id=pg_temp.u(81) ORDER BY id LIMIT 1;
UPDATE orders SET payout_held = true WHERE id=(SELECT id FROM held81);
SELECT pg_temp.check('earnings on hold are never used for a debt', ARRAY[
  $zz$pg_temp.avail(pg_temp.u(81)) = 1000$zz$,
  $zz$(pickup_settle_debt_from_available(pg_temp.u(81),'k81')->>'recovered_cents')::int = 1000$zz$,
  $zz$seller_debt_balance(pg_temp.u(81)) = 500$zz$,
  $zz$(SELECT payout_paid_amount_cents = 0 FROM orders WHERE id=(SELECT id FROM held81))$zz$,
  $zz$pg_temp.avail(pg_temp.u(81)) = 0$zz$]);
UPDATE orders SET payout_held = false WHERE id=(SELECT id FROM held81);
UPDATE pickup_protection_settings SET enabled = false;
SELECT pg_temp.check('while the programme is off the withdrawal rule is exactly today''s: a recorded debt blocks nothing and nothing is recovered', ARRAY[
  $zz$seller_debt_balance(pg_temp.u(81)) = 500 AND seller_withdrawal_allowed(pg_temp.u(81))$zz$,
  $zz$(pickup_settle_debt_from_available(pg_temp.u(81),'k-off')->>'recovered_cents')::int = 0$zz$,
  $zz$(pickup_recover_debts_due()->>'recovered_cents')::int = 0$zz$,
  $zz$pg_temp.avail(pg_temp.u(81)) = 1000 AND seller_debt_balance(pg_temp.u(81)) = 500$zz$]);
INSERT INTO payout_requests(user_id,amount_cents) VALUES (pg_temp.u(81),1000);
SELECT pg_temp.check('switched off: that seller''s withdrawal goes through as it does today, and no browser role can run the debt steps', ARRAY[
  $zz$(SELECT count(*)=1 FROM payout_requests WHERE user_id=pg_temp.u(81) AND amount_cents=1000)$zz$,
  $zz$NOT has_function_privilege('authenticated','pickup_settle_debt_from_available(uuid,text)','EXECUTE') AND NOT has_function_privilege('anon','pickup_recover_debts_due()','EXECUTE')$zz$]);

-- ══════════ Dec 11 2026: timed safety check-ins, commission and card-processing lines, shared stock ══════════
UPDATE pickup_protection_settings SET enabled = true;
INSERT INTO profiles(id) SELECT pg_temp.u(n) FROM unnest(ARRAY[90,91,92]) n ON CONFLICT DO NOTHING;
UPDATE profiles SET id_status='approved' WHERE id IN (pg_temp.u(90),pg_temp.u(91),pg_temp.u(92));
INSERT INTO orders(seller_id,buyer_id,carrier_delivered_at,status,created_at,amount,payment_status)
  SELECT pg_temp.u(90), gen_random_uuid(), now()-interval '90 days','delivered',now()-interval '100 days',1,'paid' FROM generate_series(1,5);
-- Rehearsal clock: moves the recorded arrivals back in time (the arrival record itself is permanent in real use).
CREATE FUNCTION pg_temp.both(_o uuid, _mins int) RETURNS boolean LANGUAGE plpgsql AS $$ BEGIN
  ALTER TABLE order_pickup_events DISABLE TRIGGER order_pickup_events_permanent;
  UPDATE order_pickup_events SET created_at = now() - make_interval(mins => _mins) WHERE order_id=_o AND kind='arrival';
  ALTER TABLE order_pickup_events ENABLE TRIGGER order_pickup_events_permanent;
  RETURN true;
END $$;
-- One whole pickup checkout for a buyer: hold, place and tax, charges, price, payment.
CREATE FUNCTION pg_temp.buy(_l uuid, _b uuid, _pi text) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE _o uuid; _t bigint; BEGIN
  _o := (pickup_checkout_open(_b,_l,5000,5000,'sandbox','v1_2026',now())->>'order_id')::uuid;
  PERFORM pickup_lock_place(_o, pg_temp.place(pg_temp.u(90)), 438, 'stripe_tax', 'taxcalc_'||_pi, 'US-NY');
  PERFORM pickup_checkout_set_charges(_o, 250, 190);
  _t := (pickup_checkout_price(_o,_b)->>'total_cents')::bigint;
  RETURN (pickup_checkout_paid(_o,_pi,_t,'usd','sandbox')->>'already')='false';
END $$;
CREATE FUNCTION pg_temp.asked() RETURNS int LANGUAGE sql AS $$ SELECT (pickup_safety_prompts_due()->>'asked')::int $$;
SELECT pg_temp.ready(pg_temp.u(9500),pg_temp.u(90),pg_temp.u(91),20000);
SELECT pg_temp.check('nobody is asked before both people have arrived, or in the first ten minutes', ARRAY[
  $zz$pg_temp.asked() = 0$zz$,
  $zz$(pg_temp.arrive(pg_temp.u(9500),pg_temp.u(90))->>'ok')::boolean$zz$,
  $zz$pg_temp.both(pg_temp.u(9500),25)$zz$,
  $zz$pg_temp.asked() = 0$zz$,
  $zz$(pg_temp.arrive(pg_temp.u(9500),pg_temp.u(91))->>'ok')::boolean$zz$,
  $zz$pg_temp.asked() = 0$zz$]);
SELECT pg_temp.both(pg_temp.u(9500),11);
SELECT pg_temp.check('ten minutes after both arrived each person is asked once, however often the schedule runs', ARRAY[
  $zz$pg_temp.asked() = 2$zz$,
  $zz$pg_temp.asked() = 0$zz$,
  $zz$(SELECT count(*)=2 AND bool_and(source='timed' AND slot=1 AND answer IS NULL) FROM pickup_safety_checkins WHERE order_id=pg_temp.u(9500))$zz$,
  $zz$pickup_safety_pending(pg_temp.u(9500),pg_temp.u(91)) ->> 'source' = 'timed'$zz$,
  $zz$pickup_safety_pending(pg_temp.u(9500),pg_temp.u(30)) IS NULL$zz$]);
SELECT pg_temp.check('an answer must be one of the six, from one of the two people; "Everything is okay" closes the question', ARRAY[
  $zz$pg_temp.fails($q$SELECT pickup_safety_answer(pg_temp.u(9500),pg_temp.u(91),'fine')$q$, '%choose one of the answers%')$zz$,
  $zz$pg_temp.fails($q$SELECT pickup_safety_answer(pg_temp.u(9500),pg_temp.u(30),'okay')$q$, '%order not found%')$zz$,
  $zz$(SELECT r->>'next'='none' AND (r->>'ok')::boolean FROM pickup_safety_answer(pg_temp.u(9500),pg_temp.u(91),'okay') r)$zz$,
  $zz$pickup_safety_pending(pg_temp.u(9500),pg_temp.u(91)) IS NULL$zz$,
  $zz$pickup_safety_pending(pg_temp.u(9500),pg_temp.u(90)) IS NOT NULL$zz$]);
SELECT pg_temp.both(pg_temp.u(9500),21);
SELECT pg_temp.check('the second check-in comes at twenty minutes; an unanswered one decides nothing (no case, hold, strike or penalty)', ARRAY[
  $zz$pg_temp.asked() = 2$zz$,
  $zz$(SELECT count(*)=1 FROM pickup_safety_checkins WHERE order_id=pg_temp.u(9500) AND user_id=pg_temp.u(90) AND slot=1 AND answer IS NULL)$zz$,
  $zz$NOT EXISTS (SELECT 1 FROM order_pickup_cases WHERE order_id=pg_temp.u(9500))$zz$,
  $zz$(SELECT hold_reason IS NULL FROM order_pickup_details WHERE order_id=pg_temp.u(9500))$zz$,
  $zz$NOT EXISTS (SELECT 1 FROM pickup_strikes WHERE user_id IN (pg_temp.u(90),pg_temp.u(91)))$zz$,
  $zz$NOT EXISTS (SELECT 1 FROM pickup_penalties WHERE order_id=pg_temp.u(9500))$zz$]);
SELECT pg_temp.check('"Can''t find each other" uses the one 15-minute extension and can never create a second', ARRAY[
  $zz$(SELECT r->>'next'='coordination' AND (r->'extension'->>'ok')::boolean FROM pickup_safety_answer(pg_temp.u(9500),pg_temp.u(90),'cant_find') r)$zz$,
  $zz$(SELECT coordination_extended_at IS NOT NULL FROM order_pickup_appointments WHERE id=pg_temp.appt(pg_temp.u(9500)))$zz$,
  $zz$(SELECT r->'extension'->>'reason'='already_used' FROM pickup_safety_answer(pg_temp.u(9500),pg_temp.u(91),'cant_find') r)$zz$,
  $zz$(SELECT count(*)=1 FROM order_pickup_events WHERE order_id=pg_temp.u(9500) AND kind='coordination')$zz$]);
SELECT pg_temp.check('"Need more time", "Ready to complete" and "Problem with merchandise" are recorded and point to the next screen, without pausing anything', ARRAY[
  $zz$(pickup_safety_answer(pg_temp.u(9500),pg_temp.u(91),'more_time')->>'next')='none'$zz$,
  $zz$(pickup_safety_answer(pg_temp.u(9500),pg_temp.u(91),'ready')->>'next')='handover'$zz$,
  $zz$(pickup_safety_answer(pg_temp.u(9500),pg_temp.u(91),'merchandise_problem')->>'next')='inspection'$zz$,
  $zz$(SELECT count(*)=3 FROM pickup_safety_checkins WHERE order_id=pg_temp.u(9500) AND user_id=pg_temp.u(91) AND source='member')$zz$,
  $zz$(SELECT hold_reason IS NULL FROM order_pickup_details WHERE order_id=pg_temp.u(9500))$zz$,
  $zz$NOT EXISTS (SELECT 1 FROM order_pickup_cases WHERE order_id=pg_temp.u(9500))$zz$]);
SELECT pg_temp.both(pg_temp.u(9500),31);
SELECT pg_temp.check('the third and last check-in comes at thirty minutes; after that nobody is asked again', ARRAY[
  $zz$pg_temp.asked() = 2$zz$,
  $zz$(SELECT max(slot)=3 FROM pickup_safety_checkins WHERE order_id=pg_temp.u(9500) AND source='timed')$zz$,
  $zz$pg_temp.both(pg_temp.u(9500),39)$zz$,
  $zz$pg_temp.asked() = 0$zz$,
  $zz$pg_temp.both(pg_temp.u(9500),120)$zz$,
  $zz$pg_temp.asked() = 0$zz$]);
SELECT pg_temp.ready(pg_temp.u(9501),pg_temp.u(90),pg_temp.u(91),20000);
SELECT pg_temp.arrive(pg_temp.u(9501),pg_temp.u(90)), pg_temp.arrive(pg_temp.u(9501),pg_temp.u(91));
SELECT pg_temp.both(pg_temp.u(9501),11);
SELECT pg_temp.check('"I feel unsafe" pauses the handover and the funds, tells staff, keeps the statement from the other person and stops further check-ins', ARRAY[
  $zz$pg_temp.asked() = 2$zz$,
  $zz$(SELECT r->>'next'='emergency' AND r->>'case' IS NOT NULL FROM pickup_safety_answer(pg_temp.u(9501),pg_temp.u(91),'unsafe','he followed me to my car zzsecret') r)$zz$,
  $zz$(SELECT hold_reason='safety' FROM order_pickup_details WHERE order_id=pg_temp.u(9501))$zz$,
  $zz$(SELECT count(*)=1 FROM order_pickup_cases WHERE order_id=pg_temp.u(9501) AND kind='safety' AND reported_by=pg_temp.u(91))$zz$,
  $zz$(SELECT r->>'ok'='false' FROM pickup_accept_item(pg_temp.u(9501),pg_temp.u(91)) r)$zz$,
  $zz$NOT EXISTS (SELECT 1 FROM notifications WHERE body LIKE '%zzsecret%')$zz$,
  $zz$pg_temp.both(pg_temp.u(9501),21)$zz$,
  $zz$pg_temp.asked() = 0$zz$,
  $zz$pickup_safety_pending(pg_temp.u(9501),pg_temp.u(90)) IS NULL$zz$,
  $zz$NOT EXISTS (SELECT 1 FROM pickup_strikes WHERE user_id IN (pg_temp.u(90),pg_temp.u(91)))$zz$]);
SELECT pg_temp.ready(pg_temp.u(9502),pg_temp.u(90),pg_temp.u(91),20000);
SELECT pg_temp.arrive(pg_temp.u(9502),pg_temp.u(90)), pg_temp.arrive(pg_temp.u(9502),pg_temp.u(91));
SELECT pg_temp.both(pg_temp.u(9502),11);
SELECT pg_temp.asked();
SELECT pickup_accept_item(pg_temp.u(9502),pg_temp.u(91));
SELECT pg_temp.check('a completed pickup is never asked again and takes no more answers', ARRAY[
  $zz$(confirm_pickup_handoff(pg_temp.u(9502),pg_temp.u(90),pg_temp.code(pg_temp.u(9502)))->>'ok')::boolean$zz$,
  $zz$pg_temp.both(pg_temp.u(9502),21)$zz$,
  $zz$pg_temp.asked() = 0$zz$,
  $zz$pickup_safety_pending(pg_temp.u(9502),pg_temp.u(91)) IS NULL$zz$,
  $zz$pg_temp.fails($q$SELECT pickup_safety_answer(pg_temp.u(9502),pg_temp.u(91),'okay')$q$, '%pickup is not open%')$zz$]);
SELECT pg_temp.ready(pg_temp.u(9503),pg_temp.u(90),pg_temp.u(91),20000);
SELECT pg_temp.arrive(pg_temp.u(9503),pg_temp.u(90)), pg_temp.arrive(pg_temp.u(9503),pg_temp.u(91));
SELECT pg_temp.check('leaving the area asks that person for a status check; it is not a penalty and timed check-ins wait until both are back', ARRAY[
  $zz$(pickup_location_update(pg_temp.u(9503),pg_temp.u(91),42.8964,-78.8784,10,now())->>'departed')::boolean$zz$,
  $zz$pickup_safety_pending(pg_temp.u(9503),pg_temp.u(91)) ->> 'source' = 'departure'$zz$,
  $zz$pickup_safety_pending(pg_temp.u(9503),pg_temp.u(90)) IS NULL$zz$,
  $zz$pg_temp.both(pg_temp.u(9503),11)$zz$,
  $zz$pg_temp.asked() = 0$zz$,
  $zz$(pickup_safety_answer(pg_temp.u(9503),pg_temp.u(91),'okay')->>'ok')::boolean$zz$,
  $zz$NOT EXISTS (SELECT 1 FROM pickup_strikes WHERE user_id=pg_temp.u(91)) AND NOT EXISTS (SELECT 1 FROM order_pickup_cases WHERE order_id=pg_temp.u(9503))$zz$]);
SELECT pg_temp.check('only the Owner can change how often check-ins are asked, with a reason, and staff can read one pickup''s check-ins', ARRAY[
  $zz$pg_temp.fails($q$SELECT set_pickup_protection_settings(pg_temp.u(2),'{"safety_checkin_interval_minutes":5}','x')$q$, '%only the Owner%')$zz$,
  $zz$(set_pickup_protection_settings(pg_temp.u(1),'{"safety_checkin_interval_minutes":5,"safety_checkin_count":2}','Shorter check-ins for a trial')->>'safety_checkin_interval_minutes')::int = 5$zz$,
  $zz$(set_pickup_protection_settings(pg_temp.u(1),'{"safety_checkin_interval_minutes":10,"safety_checkin_count":3}','Back to the approved values')->>'safety_checkin_count')::int = 3$zz$,
  $zz$jsonb_array_length(pickup_safety_history(pg_temp.u(9500))) >= 8$zz$,
  $zz$NOT has_function_privilege('authenticated','pickup_safety_answer(uuid,uuid,text,text)','EXECUTE') AND NOT has_function_privilege('anon','pickup_safety_prompts_due()','EXECUTE')
      AND NOT has_table_privilege('authenticated','pickup_safety_checkins','SELECT')$zz$]);

-- Commission, card-processing line and stock at pickup checkout
INSERT INTO listings(id,seller_id,title,price,quantity) VALUES (pg_temp.u(9600),pg_temp.u(90),'One of a kind',200,1),(pg_temp.u(9601),pg_temp.u(90),'Two in stock',50,2);
SELECT pickup_listing_set(pg_temp.u(90),pg_temp.u(9600),'pickup',pg_temp.place(pg_temp.u(90))), pickup_listing_set(pg_temp.u(90),pg_temp.u(9601),'both',pg_temp.place(pg_temp.u(90)));
CREATE TEMP TABLE co1 AS SELECT (pickup_checkout_open(pg_temp.u(91),pg_temp.u(9600),20000,20000,'sandbox','v1_2026',now())->>'order_id')::uuid id;
SELECT pg_temp.check('commission and the card-processing line can only be set after the place and its tax are fixed, and only within limits', ARRAY[
  $zz$pg_temp.fails($q$SELECT pickup_checkout_set_charges((SELECT id FROM co1),1000,700)$q$, '%not fixed before payment%')$zz$,
  $zz$(SELECT pickup_lock_place(id, pg_temp.place(pg_temp.u(90)), 1750, 'stripe_tax', 'taxcalc_co1', 'US-NY') IS NOT NULL FROM co1)$zz$,
  $zz$pg_temp.fails($q$SELECT pickup_checkout_set_charges((SELECT id FROM co1),20001,700)$q$, '%commission is not valid%')$zz$,
  $zz$pg_temp.fails($q$SELECT pickup_checkout_set_charges((SELECT id FROM co1),1000,5000)$q$, '%card-processing amount is not valid%')$zz$,
  $zz$(SELECT (r->>'seller_payout_cents')::int = 19000 FROM pickup_checkout_set_charges((SELECT id FROM co1),1000,700) r)$zz$]);
SELECT pg_temp.check('the price shown is item + protection fee + card processing + sales tax, and cannot change once shown', ARRAY[
  $zz$(SELECT (r->>'total_cents')::int = 20000+400+700+1750 AND (r->>'processing_fee_cents')::int = 700 AND (r->>'shipping_cents')::int = 0 FROM pickup_checkout_price((SELECT id FROM co1),pg_temp.u(91)) r)$zz$,
  $zz$pg_temp.fails($q$SELECT pickup_checkout_set_charges((SELECT id FROM co1),0,0)$q$, '%checkout has ended%')$zz$,
  $zz$pg_temp.fails($q$SELECT pickup_checkout_paid((SELECT id FROM co1),'pi_co1',22150,'usd','sandbox')$q$, '%does not match the price shown%')$zz$]);
SELECT pg_temp.check('payment records the order with its listing, the commission and the seller''s earnings; the same payment notice twice changes nothing', ARRAY[
  $zz$(SELECT (r->>'already')='false' FROM pickup_checkout_paid((SELECT id FROM co1),'pi_co1',22850,'usd','sandbox') r)$zz$,
  $zz$(SELECT (r->>'already')='true' FROM pickup_checkout_paid((SELECT id FROM co1),'pi_co1',22850,'usd','sandbox') r)$zz$,
  $zz$(SELECT o.payment_status='paid' AND o.listing_id=pg_temp.u(9600) AND o.commission_amount=10 AND o.seller_payout_amount=190 AND o.amount=200 AND o.buyer_processing_fee_cents=700
        AND o.final_charged_total_cents=22850 AND o.stripe_payment_intent_id='pi_co1' AND o.paid_at IS NOT NULL FROM orders o WHERE o.id=(SELECT id FROM co1))$zz$,
  $zz$(SELECT count(*)=1 FROM order_pickup_details WHERE order_id=(SELECT id FROM co1))$zz$,
  $zz$(SELECT count(*)=1 AND sum(amount_cents)=1750 FROM pickup_tax_ledger WHERE order_id=(SELECT id FROM co1))$zz$,
  $zz$(SELECT sum(amount_cents)=400 FROM verification_fund_ledger WHERE order_id=(SELECT id FROM co1))$zz$]);
SELECT pg_temp.check('the seller''s receipt shows commission and earnings but never the buyer''s tax, fee or card-processing lines; the buyer sees every line paid', ARRAY[
  $zz$(SELECT (r->>'commission_cents')::int=1000 AND (r->>'seller_payout_cents')::int=19000 AND NOT r ? 'tax_cents' AND NOT r ? 'processing_fee_cents' AND NOT r ? 'protection_fee_cents' FROM pickup_checkout_receipt((SELECT id FROM co1),pg_temp.u(90)) r)$zz$,
  $zz$(SELECT (r->>'processing_fee_cents')::int=700 AND (r->>'tax_cents')::int=1750 AND (r->>'total_cents')::int=22850 AND NOT r ? 'commission_cents' FROM pickup_checkout_receipt((SELECT id FROM co1),pg_temp.u(91)) r)$zz$,
  $zz$(SELECT (s->'sandbox'->>'commission_cents')::int >= 1000 AND (s->'sandbox'->>'processing_fee_cents')::int >= 700 AND NOT s ? 'live' FROM pickup_sales_summary() s)$zz$]);
SELECT pg_temp.check('a single item sold for pickup cannot be bought again; a listing with two units sells exactly two', ARRAY[
  $zz$pg_temp.fails($q$SELECT pickup_checkout_open(pg_temp.u(92),pg_temp.u(9600),20000,20000,'sandbox','v1_2026',now())$q$, '%already been sold%')$zz$,
  $zz$(SELECT bool_and(pg_temp.buy(pg_temp.u(9601), b, 'pi_two_'||b::text)) FROM unnest(ARRAY[pg_temp.u(91),pg_temp.u(92)]) b)$zz$,
  $zz$pg_temp.fails($q$SELECT pickup_checkout_open(pg_temp.u(91),pg_temp.u(9601),5000,5000,'sandbox','v1_2026',now())$q$, '%already been sold%')$zz$,
  $zz$(SELECT count(*)=2 FROM orders WHERE listing_id=pg_temp.u(9601) AND payment_status='paid')$zz$]);
SELECT pg_temp.check('a full refund returns every part including card processing, never more than was paid for any part, and repeats change nothing', ARRAY[
  $zz$pg_temp.fails($q$SELECT pickup_checkout_refund((SELECT id FROM co1),0,0,0,'re_x',NULL,'too much processing',701)$q$, '%cannot be more than was paid%')$zz$,
  $zz$(SELECT (r->>'refunded_total_cents')::int = 22850 FROM pickup_checkout_refund((SELECT id FROM co1),20000,400,1750,'re_co1',NULL,'Seller did not come: full refund',700) r)$zz$,
  $zz$(SELECT (r->>'already')='true' FROM pickup_checkout_refund((SELECT id FROM co1),20000,400,1750,'re_co1',NULL,'Seller did not come: full refund',700) r)$zz$,
  $zz$pg_temp.fails($q$SELECT pickup_checkout_refund((SELECT id FROM co1),0,0,0,'re_co1b',NULL,'one cent more',1)$q$, '%cannot be more than was paid%')$zz$,
  $zz$(SELECT refunded_amount = 228.50 FROM orders WHERE id=(SELECT id FROM co1))$zz$,
  $zz$(SELECT sum(amount_cents)=0 FROM pickup_tax_ledger WHERE order_id=(SELECT id FROM co1))$zz$,
  $zz$(SELECT (r->>'refunded_processing_cents')::int=700 AND (r->>'refunded_total_cents')::int=22850 FROM pickup_checkout_receipt((SELECT id FROM co1),pg_temp.u(91)) r)$zz$]);

-- The 2% protection fee is accounted for apart from the seller commission
SELECT pg_temp.check('the 2% protection fee is its own record in the Verification Fund and is never part of the seller commission or the seller''s earnings', ARRAY[
  $zz$(SELECT protection_fee_cents=400 AND commission_cents=1000 AND seller_payout_cents=19000 AND commission_cents + seller_payout_cents = merchandise_cents FROM pickup_checkouts WHERE order_id=(SELECT id FROM co1))$zz$,
  $zz$(SELECT commission_amount=10 AND seller_payout_amount=190 FROM orders WHERE id=(SELECT id FROM co1))$zz$,
  $zz$(SELECT count(*) FILTER (WHERE kind='pickup_protection_fee' AND amount_cents=400)=1 FROM verification_fund_ledger WHERE order_id=(SELECT id FROM co1))$zz$,
  $zz$pg_temp.fails($q$UPDATE pickup_checkouts SET commission_cents = commission_cents + protection_fee_cents WHERE order_id=(SELECT id FROM co1)$q$, '%pickup_checkouts_fee_apart%')$zz$,
  $zz$pg_temp.fails($q$UPDATE pickup_checkouts SET seller_payout_cents = seller_payout_cents + protection_fee_cents WHERE order_id=(SELECT id FROM co1)$q$, '%pickup_checkouts_fee_apart%')$zz$,
  $zz$(SELECT (s->'sandbox'->>'protection_fee_cents') IS NOT NULL AND (s->'sandbox'->>'commission_cents') IS NOT NULL
        AND (s->'sandbox'->>'commission_cents')::bigint + (s->'sandbox'->>'seller_earnings_cents')::bigint <= (s->'sandbox'->>'merchandise_cents')::bigint FROM pickup_sales_summary() s)$zz$]);

-- Compensation Wallet credit at pickup checkout
INSERT INTO listings(id,seller_id,title,price,quantity) VALUES (pg_temp.u(9700),pg_temp.u(90),'Wallet item',100,5);
SELECT pickup_listing_set(pg_temp.u(90),pg_temp.u(9700),'pickup',pg_temp.place(pg_temp.u(90)));
-- Credit only ever comes from a collected penalty, so the rehearsal makes it the same way.
INSERT INTO pickup_penalties(order_id, responsible, responsible_id, affected_id, merchandise_cents, penalty_cents, refund_merchandise_cents, compensation_bps)
  VALUES (pg_temp.u(9790),'seller',pg_temp.u(90),pg_temp.u(92),75000,3750,75000,8000);
SELECT pickup_penalty_collect((SELECT id FROM pickup_penalties WHERE order_id=pg_temp.u(9790)), 3750, 'rehearsal:w1');
CREATE TEMP TABLE wal0 AS SELECT available_cents a FROM compensation_balance(pg_temp.u(92));
CREATE TEMP TABLE cw AS SELECT (pickup_checkout_open(pg_temp.u(92),pg_temp.u(9700),10000,10000,'sandbox','v1_2026',now())->>'order_id')::uuid id;
SELECT pg_temp.check('wallet credit can be held only by the buyer, only after the place and tax are fixed, never more than available, and never twice', ARRAY[
  $zz$pg_temp.fails($q$SELECT pickup_checkout_use_credit((SELECT id FROM cw),pg_temp.u(92),2500)$q$, '%not fixed before payment%')$zz$,
  $zz$(SELECT pickup_lock_place(id, pg_temp.place(pg_temp.u(90)), 875, 'stripe_tax', 'taxcalc_cw', 'US-NY') IS NOT NULL FROM cw)$zz$,
  $zz$pg_temp.fails($q$SELECT pickup_checkout_use_credit((SELECT id FROM cw),pg_temp.u(91),2500)$q$, '%order not found%')$zz$]);
CREATE TEMP TABLE wh1 AS SELECT pickup_checkout_use_credit((SELECT id FROM cw),pg_temp.u(92),2500) held;
CREATE TEMP TABLE wh2 AS SELECT pickup_checkout_use_credit((SELECT id FROM cw),pg_temp.u(92),100) held;
SELECT pg_temp.check('held credit leaves the wallet at once; asking again holds nothing more', ARRAY[
  $zz$(SELECT held FROM wh1) = 2500 AND (SELECT held FROM wh2) = 2500$zz$,
  $zz$(SELECT b.available_cents = (SELECT a FROM wal0) - 2500 AND b.reserved_cents >= 2500 FROM compensation_balance(pg_temp.u(92)) b)$zz$]);
SELECT pickup_checkout_set_charges((SELECT id FROM cw), 500, 300);
SELECT pg_temp.check('credit lowers only what the card pays: tax, protection fee, commission and seller earnings are unchanged', ARRAY[
  $zz$(SELECT (r->>'total_cents')::int = 10000+200+300+875-2500 AND (r->>'credit_cents')::int = 2500 AND (r->>'tax_cents')::int = 875 AND (r->>'protection_fee_cents')::int = 200 FROM pickup_checkout_price((SELECT id FROM cw),pg_temp.u(92)) r)$zz$,
  $zz$pg_temp.fails($q$SELECT pickup_checkout_use_credit((SELECT id FROM cw),pg_temp.u(92),100)$q$, '%checkout has ended%')$zz$,
  $zz$pg_temp.fails($q$SELECT pickup_checkout_paid((SELECT id FROM cw),'pi_cw',11375,'usd','sandbox')$q$, '%does not match the price shown%')$zz$,
  $zz$(SELECT (r->>'already')='false' FROM pickup_checkout_paid((SELECT id FROM cw),'pi_cw',8875,'usd','sandbox') r)$zz$,
  $zz$(SELECT (r->>'already')='true' FROM pickup_checkout_paid((SELECT id FROM cw),'pi_cw',8875,'usd','sandbox') r)$zz$,
  $zz$(SELECT commission_cents=500 AND seller_payout_cents=9500 AND protection_fee_cents=200 AND tax_cents=875 AND credit_applied_cents=2500 FROM pickup_checkouts WHERE order_id=(SELECT id FROM cw))$zz$,
  $zz$(SELECT status='settled' AND redeemed_cents=2500 FROM compensation_reservations WHERE reference='pickup:'||(SELECT id FROM cw)::text)$zz$,
  $zz$(SELECT b.available_cents = (SELECT a FROM wal0) - 2500 FROM compensation_balance(pg_temp.u(92)) b)$zz$,
  $zz$(SELECT sum(amount_cents)=200 FROM verification_fund_ledger WHERE order_id=(SELECT id FROM cw))$zz$,
  $zz$(SELECT sum(amount_cents)=875 FROM pickup_tax_ledger WHERE order_id=(SELECT id FROM cw))$zz$]);
SELECT pg_temp.check('the buyer''s receipt shows the credit used; the seller''s never does', ARRAY[
  $zz$(SELECT (r->>'credit_applied_cents')::int=2500 AND (r->>'total_cents')::int=8875 FROM pickup_checkout_receipt((SELECT id FROM cw),pg_temp.u(92)) r)$zz$,
  $zz$(SELECT NOT r ? 'credit_applied_cents' AND (r->>'seller_payout_cents')::int=9500 FROM pickup_checkout_receipt((SELECT id FROM cw),pg_temp.u(90)) r)$zz$]);
SELECT pg_temp.check('a refund never sends the card more than the card paid and never returns more credit than was used; credit goes back to the wallet, not as cash', ARRAY[
  $zz$pg_temp.fails($q$SELECT pickup_checkout_refund((SELECT id FROM cw),10000,200,875,'re_cw_a',NULL,'Full refund, wrong split',300,2400)$q$, '%cannot be more than was paid%')$zz$,
  $zz$pg_temp.fails($q$SELECT pickup_checkout_refund((SELECT id FROM cw),10000,200,875,'re_cw_b',NULL,'Full refund, wrong split',300,2501)$q$, '%wallet credit returned cannot be more%')$zz$,
  $zz$(SELECT (r->>'refunded_total_cents')::int = 5000 AND (r->>'restored_credit_cents')::int = 0 FROM pickup_checkout_refund((SELECT id FROM cw),5000,0,0,'re_cw_1',NULL,'Part refund to the card',0,0) r)$zz$,
  $zz$(SELECT (r->>'refunded_total_cents')::int = 11375 AND (r->>'restored_credit_cents')::int = 2500 FROM pickup_checkout_refund((SELECT id FROM cw),5000,200,875,'re_cw_2',NULL,'Rest of the refund',300,2500) r)$zz$,
  $zz$(SELECT (r->>'already')='true' FROM pickup_checkout_refund((SELECT id FROM cw),5000,200,875,'re_cw_2',NULL,'Rest of the refund',300,2500) r)$zz$,
  $zz$(SELECT b.available_cents = (SELECT a FROM wal0) AND b.restored_cents >= 2500 FROM compensation_balance(pg_temp.u(92)) b)$zz$,
  $zz$(SELECT sum(merchandise_cents+fee_cents+tax_cents+processing_cents-credit_cents) = 8875 FROM pickup_checkout_refunds WHERE order_id=(SELECT id FROM cw))$zz$]);
-- leaving, starting again and running out of time all give the held credit back
CREATE TEMP TABLE cw2 AS SELECT (pickup_checkout_open(pg_temp.u(92),pg_temp.u(9700),10000,10000,'sandbox','v1_2026',now())->>'order_id')::uuid id;
SELECT pickup_lock_place(id, pg_temp.place(pg_temp.u(90)), 875, 'stripe_tax', 'taxcalc_cw2', 'US-NY') FROM cw2;
CREATE TEMP TABLE wh3 AS SELECT pickup_checkout_use_credit((SELECT id FROM cw2),pg_temp.u(92),999999) held;
SELECT pickup_checkout_cancel((SELECT id FROM cw2),pg_temp.u(92));
CREATE TEMP TABLE cw3 AS SELECT (pickup_checkout_open(pg_temp.u(92),pg_temp.u(9700),10000,10000,'sandbox','v1_2026',now())->>'order_id')::uuid id;
SELECT pickup_lock_place(id, pg_temp.place(pg_temp.u(90)), 875, 'stripe_tax', 'taxcalc_cw3', 'US-NY') FROM cw3;
SELECT pickup_checkout_use_credit((SELECT id FROM cw3),pg_temp.u(92),1000);
CREATE TEMP TABLE cw4 AS SELECT (pickup_checkout_open(pg_temp.u(92),pg_temp.u(9700),10000,10000,'sandbox','v1_2026',now())->>'order_id')::uuid id;
SELECT pickup_lock_place(id, pg_temp.place(pg_temp.u(90)), 875, 'stripe_tax', 'taxcalc_cw4', 'US-NY') FROM cw4;
SELECT pickup_checkout_use_credit((SELECT id FROM cw4),pg_temp.u(92),1000);
UPDATE pickup_checkouts SET expires_at = now() - interval '1 minute' WHERE order_id = (SELECT id FROM cw4);
SELECT pickup_checkout_expire_due(NULL);
SELECT pg_temp.check('cancelling, starting again or running out of time returns held credit; a whole wallet is capped at what the member has', ARRAY[
  $zz$(SELECT held FROM wh3) = (SELECT a FROM wal0)$zz$,
  $zz$(SELECT count(*)=3 AND bool_and(status='released') FROM compensation_reservations WHERE reference IN ('pickup:'||(SELECT id FROM cw2)::text,'pickup:'||(SELECT id FROM cw3)::text,'pickup:'||(SELECT id FROM cw4)::text))$zz$,
  $zz$(SELECT b.available_cents = (SELECT a FROM wal0) AND b.reserved_cents = (SELECT reserved_cents FROM compensation_balance(pg_temp.u(92))) FROM compensation_balance(pg_temp.u(92)) b)$zz$,
  $zz$NOT has_function_privilege('authenticated','pickup_checkout_use_credit(uuid,uuid,bigint)','EXECUTE')$zz$]);
UPDATE pickup_protection_settings SET enabled = false;
