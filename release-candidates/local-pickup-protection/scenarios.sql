\set ON_ERROR_STOP 1
CREATE FUNCTION pg_temp.check(_name text, _ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT COALESCE(_ok,false) THEN RAISE EXCEPTION 'FAIL: %', _name; END IF; RAISE NOTICE 'PASS: %', _name; END $$;
CREATE FUNCTION pg_temp.fails(_sql text, _like text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN EXECUTE _sql; RETURN false; EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE _like THEN RETURN true; END IF; RAISE NOTICE 'unexpected refusal: %', SQLERRM; RETURN false; END $$;
CREATE FUNCTION pg_temp.u(_n int) RETURNS uuid LANGUAGE sql AS $$ SELECT ('00000000-0000-0000-0000-' || lpad(_n::text, 12, '0'))::uuid $$;
CREATE FUNCTION pg_temp.code(_o uuid) RETURNS text LANGUAGE sql AS $$ SELECT code FROM order_pickup_handoffs WHERE order_id=_o $$;
CREATE FUNCTION pg_temp.wrong(_o uuid) RETURNS text LANGUAGE sql AS $$ SELECT lpad(((pg_temp.code(_o)::int + 1) % 1000000)::text, 6, '0') $$;
CREATE FUNCTION pg_temp.wallet(_u uuid) RETURNS bigint LANGUAGE sql AS $$ SELECT available_cents FROM compensation_balance(_u) $$;
CREATE FUNCTION pg_temp.appt(_o uuid) RETURNS uuid LANGUAGE sql AS $$ SELECT id FROM order_pickup_appointments WHERE order_id=_o AND status='confirmed' $$;
-- people: 1 owner, 2 admin, 10/11/12/13 sellers, 20..24 buyers (24 has no ID check), 30 outsider
-- A paid pickup order with a confirmed appointment five minutes away and both liveness checks done.
CREATE FUNCTION pg_temp.ready(_o uuid, _s uuid, _b uuid, _merch bigint) RETURNS void LANGUAGE plpgsql AS $$
DECLARE _a uuid;
BEGIN
  INSERT INTO orders(id,seller_id,buyer_id,amount,shipping_amount,seller_payout_amount,tracking_number,shipping_status,title)
  VALUES (_o,_s,_b,_merch/100.0,0,_merch/100.0*0.9,NULL,'pending_shipment','Test item');
  PERFORM pickup_begin(_o,_merch,pickup_protection_fee_cents(_merch),'v1_2026',now());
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
SELECT pg_temp.check('members and visitors cannot run any step', NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND (p.proname LIKE 'pickup\_%' OR p.proname LIKE 'compensation\_%' OR p.proname LIKE 'verification\_fund\_%' OR p.proname LIKE 'seller\_debt\_%'
    OR p.proname IN ('set_pickup_protection_settings','recover_seller_debt','seller_withdrawal_allowed','assess_seller_verification_fee','confirm_pickup_handoff','register_pickup_order'))
    AND (has_function_privilege('authenticated',p.oid,'EXECUTE') OR has_function_privilege('anon',p.oid,'EXECUTE'))));
SELECT pg_temp.check('members and visitors cannot read or write any table', NOT EXISTS (SELECT 1 FROM unnest(ARRAY['pickup_protection_settings','compensation_ledger','compensation_reservations',
  'verification_fund_ledger','pickup_penalties','seller_debts','seller_debt_recoveries','seller_verification_fees','pickup_strikes','pickup_suspensions','order_pickup_details',
  'order_pickup_appointments','order_pickup_events','order_pickup_cases','order_pickup_handoffs']) t, unnest(ARRAY['anon','authenticated']) r, unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE']) p
  WHERE has_table_privilege(r, 'public.'||t, p)));

-- ── Settings: the Owner's approved values, off until the Owner switches it on
SELECT pg_temp.check('approved values: 2% up to $10, 5% up to $15, 80/20, $5 after $50', (SELECT fee_bps=200 AND fee_cap_cents=1000 AND no_show_bps=500 AND no_show_cap_cents=1500
  AND compensation_bps=8000 AND seller_verification_fee_cents=500 AND seller_verification_threshold_cents=5000 FROM pickup_protection_settings));
SELECT pg_temp.check('approved values: 300 ft, 500 ft, 30 m, 60 s, 15+15 minutes, address 10 minutes, 7/14 days, 12 h, 24 h, 3 strikes, 4 h', (SELECT arrival_radius_ft=300 AND departure_radius_ft=500
  AND max_accuracy_m=30 AND max_reading_age_s=60 AND grace_minutes=15 AND coordination_minutes=15 AND address_release_minutes=10 AND schedule_days=7 AND max_extension_days=14
  AND reschedule_notice_hours=12 AND no_show_response_hours=24 AND rejection_response_hours=48 AND strike_limit=3 AND payout_hours=4 FROM pickup_protection_settings));
INSERT INTO orders(id,seller_id,buyer_id,amount,tracking_number,shipping_status) VALUES (pg_temp.u(900),pg_temp.u(10),pg_temp.u(20),40,NULL,'pending_shipment');
SELECT pg_temp.check('the programme starts switched off', pg_temp.fails($q$SELECT pickup_begin(pg_temp.u(900),4000,80,'v1',now())$q$, '%switched off%'));
SELECT pg_temp.check('an Admin cannot change the settings', pg_temp.fails($q$SELECT set_pickup_protection_settings(pg_temp.u(2),'{"enabled":true}','test')$q$, '%only the Owner%'));
SELECT pg_temp.check('the Owner must give a reason', pg_temp.fails($q$SELECT set_pickup_protection_settings(pg_temp.u(1),'{"enabled":true}',' ')$q$, '%reason is required%'));
SELECT pg_temp.check('the Owner switches it on and the change is recorded', (SELECT (r->>'enabled')::boolean FROM set_pickup_protection_settings(pg_temp.u(1),'{"enabled":true}','rehearsal') r)
  AND (SELECT count(*)=1 AND bool_and((before->>'enabled')='false' AND (after->>'enabled')='true' AND (after->>'fee_bps')='200') FROM pickup_protection_settings_history));
SELECT pg_temp.check('the settings history cannot be edited', pg_temp.fails($q$UPDATE pickup_protection_settings_history SET reason='x'$q$, '%permanent%'));

-- ── Fee and penalty amounts
SELECT pg_temp.check('protection fee: $40 -> $0.80, $200 -> $4, $500 -> $10, $2,000 -> $10 (cap)', pickup_protection_fee_cents(4000)=80 AND pickup_protection_fee_cents(20000)=400
  AND pickup_protection_fee_cents(50000)=1000 AND pickup_protection_fee_cents(200000)=1000);
SELECT pg_temp.check('protection fee has no minimum: $0.20 -> $0.00, $1 -> $0.02', pickup_protection_fee_cents(20)=0 AND pickup_protection_fee_cents(100)=2);
SELECT pg_temp.check('no-show penalty: $200 -> $10, $300 -> $15, $1,000 -> $15 (cap)', pickup_no_show_penalty_cents(20000)=1000 AND pickup_no_show_penalty_cents(30000)=1500 AND pickup_no_show_penalty_cents(100000)=1500);

-- ── Starting a protected pickup
INSERT INTO orders(id,seller_id,buyer_id,amount,tracking_number,shipping_status) VALUES (pg_temp.u(901),pg_temp.u(10),pg_temp.u(24),40,NULL,'pending_shipment');
SELECT pg_temp.check('a buyer without a valid ID check cannot start a pickup', pg_temp.fails($q$SELECT pickup_begin(pg_temp.u(901),4000,80,'v1',now())$q$, '%identity verification is required%'));
SELECT pg_temp.check('a fee above the approved rate is refused', pg_temp.fails($q$SELECT pickup_begin(pg_temp.u(900),4000,81,'v1',now())$q$, '%approved rate%'));
SELECT pg_temp.check('the pickup policy must have been accepted', pg_temp.fails($q$SELECT pickup_begin(pg_temp.u(900),4000,80,'',now())$q$, '%policy%'));
SELECT pickup_begin(pg_temp.u(900),4000,80,'v1_2026',now());
SELECT pg_temp.check('starting twice records the fee once', (pickup_begin(pg_temp.u(900),4000,80,'v1_2026',now())->>'already')::boolean
  AND (SELECT count(*)=1 AND sum(amount_cents)=80 FROM verification_fund_ledger WHERE order_id=pg_temp.u(900)));
SELECT pg_temp.check('first day limit is 7 days after payment, last possible is 14', (SELECT deadline_at = paid_at + interval '7 days' AND max_deadline_at = paid_at + interval '14 days' FROM order_pickup_details WHERE order_id=pg_temp.u(900)));

-- ── Agreeing a time and place
SELECT pg_temp.check('the buyer cannot set the meeting place', pg_temp.fails($q$SELECT pickup_propose_appointment(pg_temp.u(900),pg_temp.u(20),now()+interval '1 day',42.0,-78.0,'x')$q$, '%only the seller%'));
SELECT pg_temp.check('the seller must give the meeting place', pg_temp.fails($q$SELECT pickup_propose_appointment(pg_temp.u(900),pg_temp.u(10),now()+interval '1 day')$q$, '%must give the meeting place%'));
SELECT pg_temp.check('an outsider cannot propose', pg_temp.fails($q$SELECT pickup_propose_appointment(pg_temp.u(900),pg_temp.u(30),now()+interval '1 day')$q$, '%order not found%'));
SELECT pg_temp.check('a time after day 7 is refused', pg_temp.fails($q$SELECT pickup_propose_appointment(pg_temp.u(900),pg_temp.u(20),now()+interval '10 days')$q$, '%before the deadline%'));
SELECT pg_temp.check('one person agreeing to more time is not enough', NOT (pickup_agree_extension(pg_temp.u(900),pg_temp.u(20))->>'extended')::boolean
  AND pg_temp.fails($q$SELECT pickup_propose_appointment(pg_temp.u(900),pg_temp.u(20),now()+interval '10 days')$q$, '%before the deadline%'));
SELECT pg_temp.check('when both agree, day 10 is allowed and day 15 is not', (pickup_agree_extension(pg_temp.u(900),pg_temp.u(10))->>'extended')::boolean
  AND pg_temp.fails($q$SELECT pickup_propose_appointment(pg_temp.u(900),pg_temp.u(20),now()+interval '15 days')$q$, '%before the deadline%'));
CREATE TEMP TABLE a1 AS SELECT pickup_propose_appointment(pg_temp.u(900),pg_temp.u(20),now()+interval '10 days') id;
SELECT pg_temp.check('the person who proposed cannot confirm their own proposal', pg_temp.fails(format($q$SELECT pickup_answer_appointment(%L,pg_temp.u(20),true)$q$, (SELECT id FROM a1)), '%appointment not found%'));
SELECT pg_temp.check('the seller confirming must add the meeting place', pg_temp.fails(format($q$SELECT pickup_answer_appointment(%L,pg_temp.u(10),true)$q$, (SELECT id FROM a1)), '%must give the meeting place%'));
SELECT pg_temp.check('both agreed: the appointment is confirmed', (SELECT (pickup_answer_appointment(id,pg_temp.u(10),true,42.8864,-78.8784,'1 Test Plaza, Buffalo NY')->>'confirmed')::boolean FROM a1));
CREATE TEMP TABLE a2 AS SELECT pickup_propose_appointment(pg_temp.u(900),pg_temp.u(20),now()+interval '11 days') id;
SELECT pg_temp.check('a free reschedule with enough notice moves the appointment', (SELECT (pickup_answer_appointment(id,pg_temp.u(10),true,42.8864,-78.8784,'1 Test Plaza, Buffalo NY')->>'confirmed')::boolean FROM a2)
  AND (SELECT status='superseded' FROM order_pickup_appointments WHERE id=(SELECT id FROM a1)) AND (SELECT buyer_reschedules=1 AND seller_reschedules=0 FROM order_pickup_details WHERE order_id=pg_temp.u(900)));
SELECT pg_temp.check('the same person has no second free reschedule', pg_temp.fails($q$SELECT pickup_propose_appointment(pg_temp.u(900),pg_temp.u(20),now()+interval '12 days')$q$, '%already used%'));
UPDATE order_pickup_appointments SET starts_at = now()+interval '6 hours' WHERE id=(SELECT id FROM a2);
SELECT pg_temp.check('a reschedule with less than 12 hours notice is refused', pg_temp.fails($q$SELECT pickup_propose_appointment(pg_temp.u(900),pg_temp.u(10),now()+interval '2 days',42.8864,-78.8784,'x')$q$, '%12 hours notice%'));

-- ── The exact address
SELECT pg_temp.check('no address before both liveness checks', (pickup_meeting_address(pg_temp.u(900),pg_temp.u(20))->>'reason')='liveness_required');
SELECT pg_temp.check('a liveness result needs a real provider reference', pg_temp.fails($q$SELECT pickup_record_liveness(pg_temp.u(900),pg_temp.u(20),'','')$q$, '%provider result%'));
SELECT pickup_record_liveness(pg_temp.u(900),pg_temp.u(20),'test','b'); 
SELECT pg_temp.check('one liveness check is not enough', (pickup_meeting_address(pg_temp.u(900),pg_temp.u(20))->>'reason')='liveness_required');
SELECT pickup_record_liveness(pg_temp.u(900),pg_temp.u(10),'test','s');
SELECT pg_temp.check('no address earlier than 10 minutes before', (pickup_meeting_address(pg_temp.u(900),pg_temp.u(20))->>'reason')='too_early');
UPDATE order_pickup_appointments SET starts_at = now()+interval '11 minutes' WHERE id=(SELECT id FROM a2);
SELECT pg_temp.check('11 minutes before is still too early', (pickup_meeting_address(pg_temp.u(900),pg_temp.u(10))->>'reason')='too_early');
UPDATE order_pickup_appointments SET starts_at = now()+interval '9 minutes' WHERE id=(SELECT id FROM a2);
SELECT pg_temp.check('inside 10 minutes both people get the address, and each view is logged', (pickup_meeting_address(pg_temp.u(900),pg_temp.u(20))->>'address')='1 Test Plaza, Buffalo NY'
  AND (pickup_meeting_address(pg_temp.u(900),pg_temp.u(10))->>'available')::boolean AND (SELECT count(*)=2 FROM order_pickup_events WHERE order_id=pg_temp.u(900) AND kind='address_view'));
SELECT pg_temp.check('an outsider never gets the address', pg_temp.fails($q$SELECT pickup_meeting_address(pg_temp.u(900),pg_temp.u(30))$q$, '%order not found%'));

-- ── Arriving
UPDATE order_pickup_appointments SET starts_at = now()+interval '30 minutes' WHERE id=(SELECT id FROM a2);
SELECT pg_temp.check('checking in 30 minutes early is refused', (pg_temp.arrive(pg_temp.u(900),pg_temp.u(20))->>'reason')='too_early');
UPDATE order_pickup_appointments SET starts_at = now()+interval '5 minutes' WHERE id=(SELECT id FROM a2);
SELECT pg_temp.check('a 45 m reading is refused (limit 30 m)', (pickup_check_in(pg_temp.u(900),pg_temp.u(20),42.8867,-78.8784,45,now())->>'reason')='inaccurate');
SELECT pg_temp.check('a 90-second-old reading is refused (limit 60 s)', (pickup_check_in(pg_temp.u(900),pg_temp.u(20),42.8867,-78.8784,10,now()-interval '90 seconds')->>'reason')='stale');
SELECT pg_temp.check('about 400 ft away is refused (limit 300 ft)', (pickup_check_in(pg_temp.u(900),pg_temp.u(20),42.8875,-78.8784,10,now())->>'reason')='too_far');
SELECT pg_temp.check('distance is measured correctly (0.0011 degrees north is about 401 ft)', round(pickup_distance_ft(42.8864,-78.8784,42.8875,-78.8784)) BETWEEN 399 AND 403);
SELECT pg_temp.check('refused readings are kept as evidence and are not a penalty', (SELECT count(*)=4 FROM order_pickup_events WHERE order_id=pg_temp.u(900) AND kind='arrival_refused')
  AND (SELECT count(*)=0 FROM pickup_strikes) AND (SELECT count(*)=0 FROM pickup_penalties));
SELECT pg_temp.check('about 110 ft away with a good reading checks the buyer in', (pg_temp.arrive(pg_temp.u(900),pg_temp.u(20))->>'ok')::boolean AND pickup_arrived(pg_temp.appt(pg_temp.u(900)),pg_temp.u(20)));

-- ── Acceptance, then the code
SELECT pg_temp.check('the buyer cannot accept before the seller has arrived', (SELECT r->>'reason'='not_ready' AND r->'missing' ? 'seller_arrival' FROM pickup_accept_item(pg_temp.u(900),pg_temp.u(20)) r));
SELECT pg_temp.arrive(pg_temp.u(900),pg_temp.u(10));
SELECT pg_temp.check('before acceptance the buyer has no code', (SELECT code IS NULL FROM pickup_handoff_status(pg_temp.u(20), ARRAY[pg_temp.u(900)])));
SELECT pg_temp.check('the real code is useless before the buyer accepts', (SELECT r->>'reason'='not_ready' AND r->'missing' ? 'buyer_acceptance' FROM confirm_pickup_handoff(pg_temp.u(900),pg_temp.u(10),pg_temp.code(pg_temp.u(900))) r)
  AND (SELECT status='pending' AND payout_eligible_at IS NULL FROM orders WHERE id=pg_temp.u(900)));
SELECT pg_temp.check('the seller cannot accept for the buyer', pg_temp.fails($q$SELECT pickup_accept_item(pg_temp.u(900),pg_temp.u(10))$q$, '%order not found%'));
CREATE TEMP TABLE c0 AS SELECT pg_temp.code(pg_temp.u(900)) c;
SELECT pg_temp.check('the buyer accepts the item', (pickup_accept_item(pg_temp.u(900),pg_temp.u(20))->>'ok')::boolean);
SELECT pg_temp.check('now the buyer sees the code and the seller never does', (SELECT code = pg_temp.code(pg_temp.u(900)) FROM pickup_handoff_status(pg_temp.u(20), ARRAY[pg_temp.u(900)]))
  AND (SELECT code IS NULL AND role='seller' FROM pickup_handoff_status(pg_temp.u(10), ARRAY[pg_temp.u(900)])));
SELECT pg_temp.check('a wrong code is refused with 4 tries left', (SELECT r->>'reason'='wrong_code' AND (r->>'attempts_left')::int=4 FROM confirm_pickup_handoff(pg_temp.u(900),pg_temp.u(10),pg_temp.wrong(pg_temp.u(900))) r));
UPDATE order_pickup_handoffs SET code_expires_at = now() - interval '1 second' WHERE order_id=pg_temp.u(900);
SELECT pg_temp.check('an expired code is refused and hidden', (confirm_pickup_handoff(pg_temp.u(900),pg_temp.u(10),pg_temp.code(pg_temp.u(900)))->>'reason')='code_expired'
  AND (SELECT code IS NULL FROM pickup_handoff_status(pg_temp.u(20), ARRAY[pg_temp.u(900)])));
SELECT pg_temp.check('the buyer can ask for a fresh code', (pickup_accept_item(pg_temp.u(900),pg_temp.u(20))->>'ok')::boolean AND (SELECT code_expires_at > now() + interval '14 minutes' FROM order_pickup_handoffs WHERE order_id=pg_temp.u(900)));
SELECT pg_temp.check('the buyer cannot complete their own pickup', pg_temp.fails(format($q$SELECT confirm_pickup_handoff(pg_temp.u(900),pg_temp.u(20),%L)$q$, pg_temp.code(pg_temp.u(900))), '%order not found%'));
SELECT pg_temp.check('the right code completes the pickup', (SELECT (r->>'ok')::boolean AND NOT (r->>'already')::boolean FROM confirm_pickup_handoff(pg_temp.u(900),pg_temp.u(10),pg_temp.code(pg_temp.u(900))) r));
SELECT pg_temp.check('earnings become eligible exactly four hours later, not released', (SELECT status='delivered' AND payout_eligible_at = buyer_received_at + interval '4 hours' AND payout_paid_at IS NULL FROM orders WHERE id=pg_temp.u(900)));
SELECT pg_temp.check('entering the code again changes nothing', (confirm_pickup_handoff(pg_temp.u(900),pg_temp.u(10),'000000')->>'already')::boolean
  AND (SELECT count(*)=1 FROM payout_ledger_events WHERE order_id=pg_temp.u(900)) AND (SELECT count(*)=1 FROM order_pickup_events WHERE order_id=pg_temp.u(900) AND kind='completed'));
SELECT pg_temp.check('after completion the address is gone and location is no longer followed', (pickup_meeting_address(pg_temp.u(900),pg_temp.u(20))->>'reason')='completed'
  AND NOT (pickup_location_update(pg_temp.u(900),pg_temp.u(20),42.9,-78.9,10,now())->>'monitoring')::boolean);

-- ── Five wrong codes
SELECT pg_temp.ready(pg_temp.u(902),pg_temp.u(10),pg_temp.u(21),4000);
SELECT pg_temp.arrive(pg_temp.u(902),pg_temp.u(10)); SELECT pg_temp.arrive(pg_temp.u(902),pg_temp.u(21)); SELECT pickup_accept_item(pg_temp.u(902),pg_temp.u(21));
SELECT confirm_pickup_handoff(pg_temp.u(902),pg_temp.u(10),pg_temp.wrong(pg_temp.u(902))) FROM generate_series(1,4);
SELECT pg_temp.check('the fifth wrong code locks for 15 minutes and warns the buyer', (confirm_pickup_handoff(pg_temp.u(902),pg_temp.u(10),pg_temp.wrong(pg_temp.u(902)))->>'reason')='locked'
  AND (SELECT locked_until BETWEEN now()+interval '14 minutes' AND now()+interval '16 minutes' FROM order_pickup_handoffs WHERE order_id=pg_temp.u(902))
  AND EXISTS (SELECT 1 FROM notifications WHERE user_id=pg_temp.u(21) AND body LIKE '%wrong pickup code was entered 5 times%'));
SELECT pg_temp.check('while locked even the right code is refused', (confirm_pickup_handoff(pg_temp.u(902),pg_temp.u(10),pg_temp.code(pg_temp.u(902)))->>'reason')='locked');

-- ── Leaving the area, and "can't find each other"
SELECT pg_temp.ready(pg_temp.u(903),pg_temp.u(10),pg_temp.u(22),4000);
SELECT pg_temp.check('the extension needs a check-in first', (pickup_coordination_extend(pg_temp.u(903),pg_temp.u(22))->>'reason')='check_in_first');
SELECT pg_temp.arrive(pg_temp.u(903),pg_temp.u(10)); SELECT pg_temp.arrive(pg_temp.u(903),pg_temp.u(22)); SELECT pickup_accept_item(pg_temp.u(903),pg_temp.u(22));
SELECT pg_temp.check('about 400 ft away is still inside the 500 ft area', NOT (pickup_location_update(pg_temp.u(903),pg_temp.u(22),42.8875,-78.8784,10,now())->>'departed')::boolean);
SELECT pg_temp.check('about 600 ft away counts as leaving', (pickup_location_update(pg_temp.u(903),pg_temp.u(22),42.88805,-78.8784,10,now())->>'departed')::boolean);
SELECT pg_temp.check('leaving withdraws the code, asks about safety, and is not a penalty', (SELECT code IS NULL FROM pickup_handoff_status(pg_temp.u(22), ARRAY[pg_temp.u(903)]))
  AND (SELECT r->>'reason'='not_ready' AND r->'missing' ? 'buyer_arrival' FROM confirm_pickup_handoff(pg_temp.u(903),pg_temp.u(10),pg_temp.code(pg_temp.u(903))) r)
  AND EXISTS (SELECT 1 FROM notifications WHERE user_id=pg_temp.u(22) AND body LIKE '%Are you safe%') AND (SELECT count(*)=0 FROM pickup_penalties) AND (SELECT count(*)=0 FROM pickup_strikes));
SELECT pg_temp.check('coming back and checking in again restores the arrival', (pg_temp.arrive(pg_temp.u(903),pg_temp.u(22))->>'ok')::boolean AND pickup_arrived(pg_temp.appt(pg_temp.u(903)),pg_temp.u(22)));
SELECT pg_temp.check('"can''t find each other" works once and never stacks', (pickup_coordination_extend(pg_temp.u(903),pg_temp.u(22))->>'ok')::boolean
  AND (pickup_coordination_extend(pg_temp.u(903),pg_temp.u(10))->>'reason')='already_used' AND (pickup_coordination_extend(pg_temp.u(903),pg_temp.u(22))->>'reason')='already_used');

-- ── "I feel unsafe"
CREATE TEMP TABLE k_unsafe AS SELECT pickup_report_unsafe(pg_temp.u(903),pg_temp.u(22),'felt followed') id;
SELECT pg_temp.check('unsafe report freezes the handover and hides code and address', (SELECT hold_reason='safety' FROM order_pickup_details WHERE order_id=pg_temp.u(903))
  AND (SELECT r->'missing' ? 'on_hold' FROM confirm_pickup_handoff(pg_temp.u(903),pg_temp.u(10),pg_temp.code(pg_temp.u(903))) r)
  AND (pickup_meeting_address(pg_temp.u(903),pg_temp.u(10))->>'reason')='paused' AND (pickup_accept_item(pg_temp.u(903),pg_temp.u(22))->'missing') ? 'on_hold');
SELECT pg_temp.check('the other person is told only that the appointment is paused', (SELECT count(*)=1 FROM notifications WHERE user_id=pg_temp.u(10) AND body='Appointment paused for administrative review.')
  AND NOT EXISTS (SELECT 1 FROM notifications WHERE user_id=pg_temp.u(10) AND body ILIKE '%unsafe%'));
SELECT pg_temp.check('Owner and Admin are alerted urgently, and a second tap makes no second case', EXISTS (SELECT 1 FROM notifications WHERE user_id=pg_temp.u(1) AND body LIKE 'URGENT%')
  AND EXISTS (SELECT 1 FROM notifications WHERE user_id=pg_temp.u(2) AND body LIKE 'URGENT%') AND pickup_report_unsafe(pg_temp.u(903),pg_temp.u(22)) = (SELECT id FROM k_unsafe));
SELECT pg_temp.check('a safety report is never an automatic penalty or strike', (SELECT count(*)=0 FROM pickup_penalties) AND (SELECT count(*)=0 FROM pickup_strikes));

-- ── Rejecting the item
SELECT pg_temp.ready(pg_temp.u(904),pg_temp.u(10),pg_temp.u(23),4000);
SELECT pg_temp.arrive(pg_temp.u(904),pg_temp.u(10)); SELECT pg_temp.arrive(pg_temp.u(904),pg_temp.u(23)); SELECT pickup_accept_item(pg_temp.u(904),pg_temp.u(23));
SELECT pg_temp.check('a rejection needs one of the approved reasons', pg_temp.fails($q$SELECT pickup_reject_item(pg_temp.u(904),pg_temp.u(23),'did not like the seller','x')$q$, '%choose a reason%'));
SELECT pg_temp.check('a rejection needs an explanation', pg_temp.fails($q$SELECT pickup_reject_item(pg_temp.u(904),pg_temp.u(23),'wrong_item','  ')$q$, '%explanation is required%'));
CREATE TEMP TABLE k_rej AS SELECT pickup_reject_item(pg_temp.u(904),pg_temp.u(23),'undisclosed_damage','Corner is creased; not in the listing photos.') id;
SELECT pg_temp.check('a rejection (no photos needed) opens a review with 48 hours to respond', (SELECT kind='rejection' AND status='awaiting_response' AND respond_by BETWEEN now()+interval '47 hours' AND now()+interval '49 hours' FROM order_pickup_cases WHERE id=(SELECT id FROM k_rej)));
SELECT pg_temp.check('a rejection blocks the code and holds the order', (SELECT r->'missing' ? 'on_hold' FROM confirm_pickup_handoff(pg_temp.u(904),pg_temp.u(10),pg_temp.code(pg_temp.u(904))) r)
  AND (SELECT code IS NULL FROM pickup_handoff_status(pg_temp.u(23), ARRAY[pg_temp.u(904)])) AND (SELECT status='pending' AND payout_eligible_at IS NULL FROM orders WHERE id=pg_temp.u(904)));
SELECT pg_temp.check('seller, Owner and Admin are told about the rejection', EXISTS (SELECT 1 FROM notifications WHERE user_id=pg_temp.u(10) AND body LIKE '%did not accept%')
  AND EXISTS (SELECT 1 FROM notifications WHERE user_id=pg_temp.u(1) AND body LIKE '%rejected an item%') AND EXISTS (SELECT 1 FROM notifications WHERE user_id=pg_temp.u(2) AND body LIKE '%rejected an item%'));
SELECT pg_temp.check('a rejection is not a no-show: no penalty, no strike, even once confirmed', (pickup_respond_case((SELECT id FROM k_rej),pg_temp.u(10),'It was disclosed in photo 3.')->>'ok')::boolean
  AND (pickup_decide_case((SELECT id FROM k_rej),pg_temp.u(2),'confirmed','Damage not visible in listing photos')->>'decision')='confirmed'
  AND (SELECT count(*)=0 FROM pickup_penalties) AND (SELECT count(*)=0 FROM pickup_strikes) AND (SELECT hold_reason='rejection' FROM order_pickup_details WHERE order_id=pg_temp.u(904)));

-- ── An open dispute blocks completion
SELECT pg_temp.ready(pg_temp.u(905),pg_temp.u(10),pg_temp.u(20),4000);
SELECT pg_temp.arrive(pg_temp.u(905),pg_temp.u(10)); SELECT pg_temp.arrive(pg_temp.u(905),pg_temp.u(20)); SELECT pickup_accept_item(pg_temp.u(905),pg_temp.u(20));
INSERT INTO disputes(order_id) VALUES (pg_temp.u(905));
SELECT pg_temp.check('an open dispute blocks the handover', (SELECT r->'missing' ? 'dispute_open' FROM confirm_pickup_handoff(pg_temp.u(905),pg_temp.u(10),pg_temp.code(pg_temp.u(905))) r));

-- ── Buyer no-show on a $200 item (the Owner's worked example)
SELECT pg_temp.ready(pg_temp.u(906),pg_temp.u(11),pg_temp.u(21),20000);
SELECT pg_temp.check('the $200 order paid a $4 protection fee into the Verification Fund', (SELECT sum(amount_cents)=400 FROM verification_fund_ledger WHERE order_id=pg_temp.u(906)));
SELECT pg_temp.check('nobody can report a no-show without checking in themselves', pg_temp.fails($q$SELECT pickup_report_no_show(pg_temp.u(906),pg_temp.u(11))$q$, '%check in at the meeting place first%'));
SELECT pg_temp.arrive(pg_temp.u(906),pg_temp.u(11));
SELECT pg_temp.later(pg_temp.u(906), 14);
SELECT pg_temp.check('14 minutes late is inside the 15-minute grace period', pg_temp.fails($q$SELECT pickup_report_no_show(pg_temp.u(906),pg_temp.u(11))$q$, '%waiting time is not over%'));
SELECT pickup_coordination_extend(pg_temp.u(906),pg_temp.u(11)); SELECT pg_temp.later(pg_temp.u(906), 20);
SELECT pg_temp.check('after "can''t find each other", 20 minutes is still inside the 30-minute wait', pg_temp.fails($q$SELECT pickup_report_no_show(pg_temp.u(906),pg_temp.u(11))$q$, '%waiting time is not over%'));
SELECT pg_temp.later(pg_temp.u(906), 31);
CREATE TEMP TABLE k_b AS SELECT pickup_report_no_show(pg_temp.u(906),pg_temp.u(11)) id;
SELECT pg_temp.check('the report gives the buyer 24 hours to explain and charges nothing', (SELECT kind='no_show_buyer' AND status='awaiting_response' AND respond_by BETWEEN now()+interval '23 hours' AND now()+interval '25 hours' FROM order_pickup_cases WHERE id=(SELECT id FROM k_b))
  AND (SELECT count(*)=0 FROM pickup_penalties) AND EXISTS (SELECT 1 FROM notifications WHERE user_id=pg_temp.u(21) AND body LIKE '%within 24 hours%'));
SELECT pg_temp.check('nobody can decide while the 24 hours are running', pg_temp.fails(format($q$SELECT pickup_decide_case(%L,pg_temp.u(2),'confirmed','x')$q$, (SELECT id FROM k_b)), '%still has time to respond%'));
SELECT pg_temp.check('a member cannot decide a case', pg_temp.fails(format($q$SELECT pickup_decide_case(%L,pg_temp.u(11),'confirmed','x')$q$, (SELECT id FROM k_b)), '%only the Owner or an Admin%'));
SELECT pg_temp.check('only the accused person can respond', pg_temp.fails(format($q$SELECT pickup_respond_case(%L,pg_temp.u(11),'x')$q$, (SELECT id FROM k_b)), '%case not found%'));
SELECT pickup_respond_case((SELECT id FROM k_b),pg_temp.u(21),'I forgot.');
CREATE TEMP TABLE d_b AS SELECT pickup_decide_case((SELECT id FROM k_b),pg_temp.u(2),'confirmed','No arrival recorded; buyer admits forgetting') r;
SELECT pg_temp.check('$200 buyer no-show: $10 penalty, the $4 fee counts toward it, merchandise refund is $194, tax in full', (SELECT (r->>'penalty_cents')::int=1000 AND (r->>'refund_merchandise_cents')::int=19400
  AND (r->>'refund_protection_fee_cents')::int=0 AND r->>'refund_tax'='full' FROM d_b) AND (SELECT fee_offset_cents=400 AND penalty_cents=1000 FROM pickup_penalties WHERE order_id=pg_temp.u(906)));
SELECT pg_temp.check('no credit exists until the reduced refund has really gone out', pg_temp.wallet(pg_temp.u(11))=0 AND (SELECT collected_cents=0 FROM pickup_penalties WHERE order_id=pg_temp.u(906)));
SELECT pickup_buyer_refund_recorded((r->>'penalty_id')::uuid,'re_test_1') FROM d_b;
SELECT pg_temp.check('then the seller gets $8 wallet credit and PullBid Live $2', pg_temp.wallet(pg_temp.u(11))=800 AND (SELECT compensated_cents=800 AND revenue_cents=200 AND collected_cents=1000 FROM pickup_penalties WHERE order_id=pg_temp.u(906)));
SELECT pickup_buyer_refund_recorded((r->>'penalty_id')::uuid,'re_test_1') FROM d_b;
SELECT pg_temp.check('recording the refund twice pays nothing twice', pg_temp.wallet(pg_temp.u(11))=800 AND (SELECT revenue_cents=200 FROM pickup_penalties WHERE order_id=pg_temp.u(906)));
SELECT pg_temp.check('the $4 leaves the Verification Fund as penalty money, so it is never counted twice', (SELECT sum(amount_cents)=0 FROM verification_fund_ledger WHERE order_id=pg_temp.u(906)));
SELECT pg_temp.check('first confirmed strike is an official warning, not a suspension', (SELECT (r->>'strikes')::int=1 FROM d_b) AND NOT pickup_suspended(pg_temp.u(21))
  AND EXISTS (SELECT 1 FROM notifications WHERE user_id=pg_temp.u(21) AND body LIKE 'Official warning%'));
SELECT pg_temp.check('a decided case cannot be decided again', pg_temp.fails(format($q$SELECT pickup_decide_case(%L,pg_temp.u(1),'dismissed','x')$q$, (SELECT id FROM k_b)), '%already decided%'));

-- ── Seller no-show on a $300 item
SELECT pg_temp.ready(pg_temp.u(907),pg_temp.u(12),pg_temp.u(20),30000);
SELECT pg_temp.arrive(pg_temp.u(907),pg_temp.u(20)); SELECT pg_temp.later(pg_temp.u(907), 16);
CREATE TEMP TABLE k_s AS SELECT pickup_report_no_show(pg_temp.u(907),pg_temp.u(20)) id;
UPDATE order_pickup_cases SET respond_by = now() - interval '1 minute' WHERE id=(SELECT id FROM k_s);
CREATE TEMP TABLE d_s AS SELECT pickup_decide_case((SELECT id FROM k_s),pg_temp.u(1),'confirmed','No arrival and no response in 24 hours') r;
SELECT pg_temp.check('seller no-show: the buyer is refunded everything', (SELECT (r->>'refund_merchandise_cents')::int=30000 AND (r->>'refund_protection_fee_cents')::int=600 AND r->>'refund_tax'='full' AND r->>'refund_processing'='full' FROM d_s));
SELECT pg_temp.check('the seller owes the $15 penalty and cannot withdraw', seller_debt_balance(pg_temp.u(12))=1500 AND NOT seller_withdrawal_allowed(pg_temp.u(12)));
SELECT pg_temp.check('the buyer gets no credit against money that has not been recovered', pg_temp.wallet(pg_temp.u(20))=0);
SELECT pg_temp.check('recovering $5 from the seller''s next earnings gives the buyer $4 and PullBid Live $1', (SELECT (r->>'recovered_cents')::int=500 AND (r->>'payable_cents')::int=0 AND (r->>'debt_left_cents')::int=1000
  FROM recover_seller_debt(pg_temp.u(12),500,NULL,'payout-1') r) AND pg_temp.wallet(pg_temp.u(20))=400 AND (SELECT revenue_cents=100 FROM pickup_penalties WHERE order_id=pg_temp.u(907)));
SELECT pg_temp.check('the same payout never recovers twice', (SELECT (r->>'already')::boolean AND (r->>'recovered_cents')::int=500 FROM recover_seller_debt(pg_temp.u(12),500,NULL,'payout-1') r)
  AND seller_debt_balance(pg_temp.u(12))=1000 AND pg_temp.wallet(pg_temp.u(20))=400);
SELECT pg_temp.check('the rest is recovered later: buyer ends with $12, PullBid Live $3, seller is paid the remainder and may withdraw again', (SELECT (r->>'recovered_cents')::int=1000 AND (r->>'payable_cents')::int=4000
  FROM recover_seller_debt(pg_temp.u(12),5000,NULL,'payout-2') r) AND pg_temp.wallet(pg_temp.u(20))=1200 AND (SELECT revenue_cents=300 AND collected_cents=1500 FROM pickup_penalties WHERE order_id=pg_temp.u(907))
  AND seller_withdrawal_allowed(pg_temp.u(12)));
SELECT pg_temp.check('with no debt, earnings pass through untouched', (SELECT (r->>'recovered_cents')::int=0 AND (r->>'payable_cents')::int=2500 FROM recover_seller_debt(pg_temp.u(12),2500,NULL,'payout-3') r));
SELECT pg_temp.check('the seller''s $6 protection-fee refund leaves the Verification Fund', (SELECT sum(amount_cents)=0 FROM verification_fund_ledger WHERE order_id=pg_temp.u(907)));

-- ── A report that is not confirmed
SELECT pg_temp.ready(pg_temp.u(908),pg_temp.u(10),pg_temp.u(22),4000);
SELECT pg_temp.arrive(pg_temp.u(908),pg_temp.u(10)); SELECT pg_temp.later(pg_temp.u(908), 16);
CREATE TEMP TABLE k_d AS SELECT pickup_report_no_show(pg_temp.u(908),pg_temp.u(10)) id;
SELECT pickup_respond_case((SELECT id FROM k_d),pg_temp.u(22),'My phone had no signal; I was there. Photo attached.');
SELECT pg_temp.check('a dismissed report charges nothing, gives no strike and reopens the pickup', (pickup_decide_case((SELECT id FROM k_d),pg_temp.u(2),'dismissed','Buyer shown to be present')->>'decision')='dismissed'
  AND NOT EXISTS (SELECT 1 FROM pickup_penalties WHERE order_id=pg_temp.u(908)) AND NOT EXISTS (SELECT 1 FROM pickup_strikes WHERE user_id=pg_temp.u(22))
  AND (SELECT hold_reason IS NULL AND cancelled_at IS NULL FROM order_pickup_details WHERE order_id=pg_temp.u(908)));
SELECT pg_temp.check('if the other person did check in, it cannot be reported as a no-show', (pg_temp.arrive(pg_temp.u(908),pg_temp.u(22))->>'reason')='window_closed'
  AND (SELECT count(*)=0 FROM order_pickup_events WHERE order_id=pg_temp.u(907) AND user_id=pg_temp.u(12) AND kind='arrival'));

-- ── Three strikes
CREATE FUNCTION pg_temp.strike_buyer(_o uuid) RETURNS int LANGUAGE plpgsql AS $$
DECLARE _k uuid;
BEGIN
  PERFORM pg_temp.ready(_o,pg_temp.u(11),pg_temp.u(21),4000); PERFORM pg_temp.arrive(_o,pg_temp.u(11)); PERFORM pg_temp.later(_o,16);
  _k := pickup_report_no_show(_o,pg_temp.u(11)); UPDATE order_pickup_cases SET respond_by = now()-interval '1 minute' WHERE id=_k;
  RETURN (pickup_decide_case(_k,pg_temp.u(1),'confirmed','No arrival, no response')->>'strikes')::int;
END $$;
SELECT pg_temp.check('second confirmed strike is a final warning', pg_temp.strike_buyer(pg_temp.u(909))=2 AND NOT pickup_suspended(pg_temp.u(21))
  AND EXISTS (SELECT 1 FROM notifications WHERE user_id=pg_temp.u(21) AND body LIKE 'Final warning%'));
SELECT pg_temp.check('third confirmed strike suspends Local Pickup and asks the Owner/Admin to review', pg_temp.strike_buyer(pg_temp.u(910))=3 AND pickup_suspended(pg_temp.u(21))
  AND EXISTS (SELECT 1 FROM notifications WHERE user_id=pg_temp.u(1) AND body LIKE '%suspended from Local Pickup. Review required%'));
INSERT INTO orders(id,seller_id,buyer_id,amount,tracking_number,shipping_status) VALUES (pg_temp.u(911),pg_temp.u(10),pg_temp.u(21),40,NULL,'pending_shipment');
SELECT pg_temp.check('a suspended member cannot start a new pickup', pg_temp.fails($q$SELECT pickup_begin(pg_temp.u(911),4000,80,'v1',now())$q$, '%suspended%'));
SELECT pg_temp.check('a member cannot lift a suspension', pg_temp.fails($q$SELECT pickup_review_suspension(pg_temp.u(21),pg_temp.u(21),true,'please')$q$, '%only the Owner or an Admin%'));
SELECT pg_temp.check('after Owner/Admin review the member can use Local Pickup again', (pickup_review_suspension(pg_temp.u(2),pg_temp.u(21),true,'Reviewed; reinstated')->>'lifted')::boolean
  AND NOT pickup_suspended(pg_temp.u(21)) AND NOT (pickup_begin(pg_temp.u(911),4000,80,'v1',now())->>'already')::boolean);

-- ── One-time $5 seller verification fee
INSERT INTO orders(seller_id,buyer_id,amount,payment_status,status) VALUES (pg_temp.u(13),pg_temp.u(20),30,'paid','delivered'),(pg_temp.u(13),pg_temp.u(20),19,'paid','delivered');
SELECT pg_temp.check('$49 of shipped and Live sales: no fee yet', NOT (assess_seller_verification_fee(pg_temp.u(13))->>'assessed')::boolean AND seller_debt_balance(pg_temp.u(13))=0);
INSERT INTO orders(seller_id,buyer_id,amount,payment_status,status) VALUES (pg_temp.u(13),pg_temp.u(20),100,'awaiting_payment','pending'),(pg_temp.u(13),pg_temp.u(20),100,'paid','cancelled');
SELECT pg_temp.check('unpaid and cancelled sales do not count', NOT (assess_seller_verification_fee(pg_temp.u(13))->>'assessed')::boolean);
UPDATE orders SET amount=20 WHERE seller_id=pg_temp.u(13) AND amount=19;
SELECT pg_temp.check('$30 Marketplace + $20 Live reaches $50: the $5 fee is owed, nothing was charged up front', (assess_seller_verification_fee(pg_temp.u(13))->>'assessed')::boolean AND seller_debt_balance(pg_temp.u(13))=500);
INSERT INTO orders(seller_id,buyer_id,amount,payment_status,status) VALUES (pg_temp.u(13),pg_temp.u(20),500,'paid','delivered');
SELECT pg_temp.check('the fee is never charged a second time', (assess_seller_verification_fee(pg_temp.u(13))->>'already')::boolean AND seller_debt_balance(pg_temp.u(13))=500
  AND (SELECT count(*)=1 FROM seller_debts WHERE seller_id=pg_temp.u(13)));
SELECT pg_temp.check('the fee reaches the Verification Fund only when it is actually collected', (SELECT (verification_fund_summary()->>'seller_fees_cents')::int=0)
  AND (SELECT (r->>'recovered_cents')::int=500 AND (r->>'payable_cents')::int=1500 FROM recover_seller_debt(pg_temp.u(13),2000,NULL,'payout-13') r)
  AND (verification_fund_summary()->>'seller_fees_cents')::int=500);
INSERT INTO orders(id,seller_id,buyer_id,amount,payment_status,status,tracking_number) SELECT pg_temp.u(920+n),pg_temp.u(14),pg_temp.u(20),100,'paid','delivered',NULL FROM generate_series(1,5) n;
SELECT register_pickup_order(pg_temp.u(920+n)) FROM generate_series(1,5) n;
SELECT pg_temp.check('a pickup-only seller with $500 of pickup sales owes no verification fee', NOT (assess_seller_verification_fee(pg_temp.u(14))->>'assessed')::boolean
  AND (assess_seller_verification_fee(pg_temp.u(14))->>'qualifying_cents')::int=0 AND seller_debt_balance(pg_temp.u(14))=0);
INSERT INTO orders(seller_id,buyer_id,amount,payment_status,status) VALUES (pg_temp.u(14),pg_temp.u(20),50,'paid','delivered');
SELECT pg_temp.check('once that seller ships $50 of orders the standard fee applies', (assess_seller_verification_fee(pg_temp.u(14))->>'assessed')::boolean AND seller_debt_balance(pg_temp.u(14))=500);
SELECT seller_debt_add(pg_temp.u(14),'shipping_adjustment',300,NULL,NULL,'ship-adj-1','Label cost more than charged');
SELECT pg_temp.check('debts are recovered oldest first and never more than is owed', (SELECT (r->>'recovered_cents')::int=600 AND (r->>'payable_cents')::int=0 AND (r->>'debt_left_cents')::int=200 FROM recover_seller_debt(pg_temp.u(14),600,NULL,'payout-14') r)
  AND (SELECT recovered_cents=500 FROM seller_debts WHERE seller_id=pg_temp.u(14) AND kind='verification_fee') AND (SELECT recovered_cents=100 FROM seller_debts WHERE seller_id=pg_temp.u(14) AND kind='shipping_adjustment'));

-- ── Compensation Wallet spending (seller 11 holds $8 + two later $1.60 credits? check exact)
SELECT pickup_buyer_refund_recorded(id,'re_'||id) FROM pickup_penalties WHERE responsible='buyer' AND collected_cents=0;
CREATE TEMP TABLE w0 AS SELECT pg_temp.wallet(pg_temp.u(11)) c;
SELECT pg_temp.check('seller 11 holds $8.00 + $1.60 + $1.60 from three confirmed buyer no-shows', (SELECT c=1120 FROM w0));
SELECT pg_temp.check('a hold can never exceed the available credit', compensation_reserve(pg_temp.u(11),5000,'bid:1')=1120 AND pg_temp.wallet(pg_temp.u(11))=0
  AND (SELECT reserved_cents=1120 FROM compensation_balance(pg_temp.u(11))));
SELECT pg_temp.check('the same bid asking again gets the same hold, and a second purchase gets nothing', compensation_reserve(pg_temp.u(11),5000,'bid:1')=1120 AND compensation_reserve(pg_temp.u(11),500,'order:2')=0);
SELECT pg_temp.check('being outbid returns the whole hold, once', compensation_release('bid:1')=1120 AND compensation_release('bid:1')=0 AND pg_temp.wallet(pg_temp.u(11))=1120);
SELECT pg_temp.check('a $5 purchase holds $5 and leaves the rest', compensation_reserve(pg_temp.u(11),500,'order:3')=500 AND pg_temp.wallet(pg_temp.u(11))=620);
SELECT pg_temp.check('settling spends it exactly once', compensation_settle('order:3')=500 AND compensation_settle('order:3')=500 AND compensation_release('order:3')=0
  AND (SELECT available_cents=620 AND reserved_cents=0 AND redeemed_cents=500 FROM compensation_balance(pg_temp.u(11))));
SELECT pg_temp.check('a winning bid that ends lower spends less and returns the difference', compensation_reserve(pg_temp.u(11),600,'bid:4')=600 AND compensation_settle('bid:4',450)=450 AND pg_temp.wallet(pg_temp.u(11))=170);
SELECT pg_temp.check('a refund puts the credit part back in the wallet, never more than was spent, never twice', compensation_restore('order:3',900,'refund-a')=500 AND compensation_restore('order:3',500,'refund-b')=0
  AND compensation_restore('order:3',500,'refund-a')=0 AND (SELECT available_cents=670 AND restored_cents=500 FROM compensation_balance(pg_temp.u(11))));
SELECT pg_temp.check('another member cannot use someone else''s reference', pg_temp.fails($q$SELECT compensation_reserve(pg_temp.u(20),100,'bid:4')$q$, '%another member%'));
SELECT pg_temp.check('every cent of wallet credit is backed by a collected penalty', (SELECT COALESCE(sum(available_delta),0) FROM compensation_ledger WHERE kind='credit') = (SELECT sum(compensated_cents) FROM pickup_penalties)
  AND (SELECT sum(compensated_cents + revenue_cents) = sum(collected_cents) FROM pickup_penalties)
  AND (SELECT sum(available_delta + reserved_delta) FROM compensation_ledger) = (SELECT sum(compensated_cents) FROM pickup_penalties) - 450);
SELECT pg_temp.check('wallet, fund and evidence records cannot be edited or deleted', pg_temp.fails($q$UPDATE compensation_ledger SET available_delta = 999999$q$, '%permanent%')
  AND pg_temp.fails($q$DELETE FROM verification_fund_ledger$q$, '%permanent%') AND pg_temp.fails($q$DELETE FROM order_pickup_events$q$, '%permanent%') AND pg_temp.fails($q$UPDATE seller_debt_recoveries SET amount_cents=1$q$, '%permanent%'));

-- ── Verification Fund
SELECT pg_temp.check('the fund holds collected seller fees plus protection fees, less refunds and penalty reclassification', (SELECT (s->>'balance_cents')::bigint = (SELECT sum(amount_cents) FROM verification_fund_ledger)
  AND (s->>'seller_fees_cents')::int=1000 AND (s->>'balance_cents')::bigint > 0 FROM verification_fund_summary() s));
SELECT pg_temp.check('an Admin cannot record a withdrawal', pg_temp.fails($q$SELECT verification_fund_record_outflow(pg_temp.u(2),'owner_withdrawal',100,'x','w1')$q$, '%only the Owner%'));
SELECT pg_temp.check('the Owner cannot withdraw more than the fund holds', pg_temp.fails($q$SELECT verification_fund_record_outflow(pg_temp.u(1),'owner_withdrawal',99999999,'x','w1')$q$, '%holds less%'));
CREATE TEMP TABLE f0 AS SELECT (verification_fund_summary()->>'balance_cents')::bigint b;
SELECT pg_temp.check('a provider bill and an Owner withdrawal are each recorded once', (SELECT (verification_fund_record_outflow(pg_temp.u(1),'provider_expense',150,'Identity check invoice','exp-1')->>'provider_expenses_cents')::int=150)
  AND (SELECT (verification_fund_record_outflow(pg_temp.u(1),'owner_withdrawal',200,'Owner draw','w-1')->>'withdrawn_cents')::int=200)
  AND (SELECT (verification_fund_record_outflow(pg_temp.u(1),'owner_withdrawal',200,'Owner draw','w-1')->>'balance_cents')::bigint = (SELECT b FROM f0) - 350));
