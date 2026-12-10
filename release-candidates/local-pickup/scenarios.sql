\set ON_ERROR_STOP 1
CREATE FUNCTION pg_temp.check(_name text, _ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT COALESCE(_ok,false) THEN RAISE EXCEPTION 'FAIL: %', _name; END IF; RAISE NOTICE 'PASS: %', _name; END $$;
CREATE FUNCTION pg_temp.fails(_sql text, _like text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN EXECUTE _sql; RETURN false; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM LIKE _like; END $$;
CREATE FUNCTION pg_temp.code(_o uuid) RETURNS text LANGUAGE sql AS $$ SELECT code FROM order_pickup_handoffs WHERE order_id=_o $$;
CREATE FUNCTION pg_temp.wrong(_o uuid) RETURNS text LANGUAGE sql AS $$ SELECT lpad(((pg_temp.code(_o)::int + 1) % 1000000)::text, 6, '0') $$;
\set S  '''00000000-0000-0000-0000-00000000000a'''
\set S2 '''00000000-0000-0000-0000-00000000000c'''
\set B  '''00000000-0000-0000-0000-0000000000b1'''
\set B2 '''00000000-0000-0000-0000-0000000000b2'''
\set P1 '''00000000-0000-0000-0000-0000000000f1'''
\set P2 '''00000000-0000-0000-0000-0000000000f2'''
\set P3 '''00000000-0000-0000-0000-0000000000f3'''
\set P4 '''00000000-0000-0000-0000-0000000000f4'''
\set P5 '''00000000-0000-0000-0000-0000000000f5'''
INSERT INTO profiles(id) VALUES (:B),(:B2) ON CONFLICT DO NOTHING;
-- Experienced seller: five earlier carrier deliveries, so new-seller screening does not apply.
INSERT INTO orders(seller_id,buyer_id,carrier_delivered_at,status,created_at)
  SELECT :S, gen_random_uuid(), now()-interval '90 days','delivered',now()-interval '100 days' FROM generate_series(1,5);
INSERT INTO orders(id,seller_id,buyer_id,amount,shipping_amount,seller_payout_amount,tracking_number,shipping_status,created_at) VALUES
 (:P1,:S,:B,40,0,36,NULL,'pending_shipment',now()-interval '2 days'),
 (:P2,:S,:B2,40,0,36,NULL,'pending_shipment',now()-interval '2 days'),
 (:P3,:S,:B,40,0,36,'9400100000000000000001','label_created',now()-interval '2 days'),
 (:P4,:S,:B,40,0,36,NULL,'pending_shipment',now()-interval '2 days'),
 (:P5,:S2,:B2,40,0,36,NULL,'pending_shipment',now()-interval '2 days');
UPDATE orders SET payment_status='awaiting_payment' WHERE id=:P4;

-- Who may run the steps
SELECT pg_temp.check('members and visitors cannot run any pickup step', NOT (
  has_function_privilege('authenticated','public.confirm_pickup_handoff(uuid,uuid,text)','EXECUTE') OR has_function_privilege('anon','public.confirm_pickup_handoff(uuid,uuid,text)','EXECUTE')
  OR has_function_privilege('authenticated','public.pickup_handoff_status(uuid,uuid[])','EXECUTE') OR has_function_privilege('anon','public.pickup_handoff_status(uuid,uuid[])','EXECUTE')
  OR has_function_privilege('authenticated','public.register_pickup_order(uuid)','EXECUTE') OR has_function_privilege('anon','public.register_pickup_order(uuid)','EXECUTE')));
SELECT pg_temp.check('members and visitors cannot read the code table', NOT (has_table_privilege('authenticated','public.order_pickup_handoffs','SELECT') OR has_table_privilege('anon','public.order_pickup_handoffs','SELECT')));
SELECT pg_temp.check('the trusted server can run them', has_function_privilege('service_role','public.confirm_pickup_handoff(uuid,uuid,text)','EXECUTE'));

-- Registering
SELECT pg_temp.check('an order with tracking cannot become a pickup', pg_temp.fails($q$SELECT register_pickup_order('00000000-0000-0000-0000-0000000000f3')$q$, '%already has shipping%'));
SELECT pg_temp.check('an ordinary order is not a pickup', pg_temp.fails($q$SELECT confirm_pickup_handoff('00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-00000000000a','123456')$q$, '%not a local pickup%'));
SELECT register_pickup_order(:P1); SELECT register_pickup_order(:P2); SELECT register_pickup_order(:P4); SELECT register_pickup_order(:P5);
SELECT pg_temp.check('the code is six digits', pg_temp.code(:P1) ~ '^[0-9]{6}$');
CREATE TEMP TABLE first_code AS SELECT pg_temp.code(:P1) c;
SELECT pg_temp.check('registering twice keeps the first code', (register_pickup_order(:P1)->>'already')::boolean AND pg_temp.code(:P1) = (SELECT c FROM first_code));

-- Who sees what
SELECT pg_temp.check('the buyer sees their code', (SELECT code = pg_temp.code(:P1) AND role='buyer' FROM pickup_handoff_status(:B, ARRAY[:P1]::uuid[])));
SELECT pg_temp.check('the seller sees the pickup but never the code', (SELECT code IS NULL AND role='seller' FROM pickup_handoff_status(:S, ARRAY[:P1]::uuid[])));
SELECT pg_temp.check('another member sees nothing', (SELECT count(*) FROM pickup_handoff_status(:B2, ARRAY[:P1]::uuid[])) = 0);
SELECT pg_temp.check('no one signed in sees nothing', (SELECT count(*) FROM pickup_handoff_status(NULL, ARRAY[:P1]::uuid[])) = 0);
SELECT pg_temp.check('an unpaid order shows no code yet', (SELECT code IS NULL FROM pickup_handoff_status(:B, ARRAY[:P4]::uuid[])));

-- Confirming
SELECT pg_temp.check('another seller cannot confirm', pg_temp.fails(format($q$SELECT confirm_pickup_handoff('00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-00000000000c',%L)$q$, pg_temp.code(:P1)), '%order not found%'));
SELECT pg_temp.check('the buyer cannot confirm their own pickup', pg_temp.fails(format($q$SELECT confirm_pickup_handoff('00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-0000000000b1',%L)$q$, pg_temp.code(:P1)), '%order not found%'));
SELECT pg_temp.check('an unpaid order cannot be completed', pg_temp.fails(format($q$SELECT confirm_pickup_handoff('00000000-0000-0000-0000-0000000000f4','00000000-0000-0000-0000-00000000000a',%L)$q$, pg_temp.code(:P4)), '%not paid%'));
SELECT pg_temp.check('a wrong code is refused with 4 tries left', (SELECT r->>'reason'='wrong_code' AND (r->>'attempts_left')::int=4 FROM confirm_pickup_handoff(:P1,:S,pg_temp.wrong(:P1)) r));
SELECT pg_temp.check('letters or a short code count as wrong', (SELECT r->>'reason'='wrong_code' AND (r->>'attempts_left')::int=3 FROM confirm_pickup_handoff(:P1,:S,'12ab') r));
SELECT pg_temp.check('a wrong code changes nothing on the order', (SELECT status='pending' AND delivered_at IS NULL AND payout_eligible_at IS NULL FROM orders WHERE id=:P1));
SELECT pg_temp.check('the right code completes the pickup', (SELECT (r->>'ok')::boolean AND NOT (r->>'already')::boolean FROM confirm_pickup_handoff(:P1,:S,pg_temp.code(:P1)) r));
SELECT pg_temp.check('the order is delivered and earnings wait exactly four hours', (SELECT status='delivered' AND shipping_status='delivered' AND payout_eligible_at = buyer_received_at + interval '4 hours' AND NOT payout_held FROM orders WHERE id=:P1));
SELECT pg_temp.check('confirming again does not restart the countdown', (SELECT (confirm_pickup_handoff(:P1,:S,'000000')->>'already')::boolean) AND (SELECT payout_eligible_at = buyer_received_at + interval '4 hours' FROM orders WHERE id=:P1));
SELECT pg_temp.check('one release record with the seller amount', (SELECT count(*)=1 AND max(amount_cents)=3600 FROM payout_ledger_events WHERE order_id=:P1 AND reason='pickup_code_confirmed'));
SELECT pg_temp.check('one delivery event', (SELECT count(*) FROM shipment_events WHERE order_id=:P1 AND source='pickup_code') = 1);
SELECT pg_temp.check('buyer and seller are both told', (SELECT count(*) FROM notifications WHERE body LIKE 'Pickup%' AND user_id IN (:B,:S)) = 2);
SELECT pg_temp.check('confirming again changes nothing', (confirm_pickup_handoff(:P1,:S,'000000')->>'already')::boolean
  AND (SELECT count(*) FROM payout_ledger_events WHERE order_id=:P1 AND reason='pickup_code_confirmed') = 1);
SELECT pg_temp.check('the code is no longer shown after pickup', (SELECT code IS NULL AND picked_up_at IS NOT NULL FROM pickup_handoff_status(:B, ARRAY[:P1]::uuid[])));

-- Guessing
SELECT confirm_pickup_handoff(:P2,:S,pg_temp.wrong(:P2)) FROM generate_series(1,4);
SELECT pg_temp.check('the fifth wrong code locks the order', (SELECT r->>'reason'='locked' FROM confirm_pickup_handoff(:P2,:S,pg_temp.wrong(:P2)) r));
SELECT pg_temp.check('while locked even the right code is refused', (SELECT r->>'reason'='locked' FROM confirm_pickup_handoff(:P2,:S,pg_temp.code(:P2)) r)
  AND (SELECT status='pending' FROM orders WHERE id=:P2));
SELECT pg_temp.check('the buyer is warned about the wrong codes', (SELECT count(*) FROM notifications WHERE user_id=:B2 AND body LIKE '%wrong pickup code%') = 1);
SELECT pg_temp.check('the seller sees the lock time', (SELECT locked_until > now() FROM pickup_handoff_status(:S, ARRAY[:P2]::uuid[])));
UPDATE order_pickup_handoffs SET locked_until = now() - interval '1 second' WHERE order_id=:P2;
SELECT pg_temp.check('after the lock the right code works', (SELECT (r->>'ok')::boolean FROM confirm_pickup_handoff(:P2,:S,pg_temp.code(:P2)) r));

-- Refund and new seller
UPDATE orders SET refunded_amount = 40 WHERE id=:P5;
SELECT pg_temp.check('a refunded order shows no code', (SELECT code IS NULL FROM pickup_handoff_status(:B2, ARRAY[:P5]::uuid[])));
SELECT pg_temp.check('a refunded order cannot be completed', pg_temp.fails(format($q$SELECT confirm_pickup_handoff('00000000-0000-0000-0000-0000000000f5','00000000-0000-0000-0000-00000000000c',%L)$q$, pg_temp.code(:P5)), '%not paid%'));
UPDATE orders SET refunded_amount = 0 WHERE id=:P5;
SELECT confirm_pickup_handoff(:P5,:S2,pg_temp.code(:P5));
SELECT pg_temp.check('a new seller''s pickup is held for payout review', (SELECT status='delivered' AND payout_held AND payout_hold_reason='new_seller_screening' FROM orders WHERE id=:P5));

-- Simultaneous double confirmation is covered by the row lock: second call returns already.
-- Switch-off keeps every record
\i switch-off.sql
SELECT pg_temp.check('switch-off stops the server steps', NOT has_function_privilege('service_role','public.confirm_pickup_handoff(uuid,uuid,text)','EXECUTE'));
SELECT pg_temp.check('switch-off keeps every pickup record', (SELECT count(*) FROM order_pickup_handoffs) = 4 AND (SELECT count(*) FROM order_pickup_handoffs WHERE picked_up_at IS NOT NULL) = 3);
