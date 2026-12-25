-- Invented accounts, suppliers and orders only; the shared database is never used.
\set OWNER '00000000-0000-0000-0000-00000000000a'
-- There is one Owner. "Without the staff code" is rehearsed by locking and unlocking that Owner's code.
\set ADMIN '00000000-0000-0000-0000-00000000000b'
\set BUYER '00000000-0000-0000-0000-000000000006'
\set CJ '00000000-0000-0000-0000-000000000201'
\set SHOPIFY '00000000-0000-0000-0000-000000000202'
CREATE FUNCTION public.ord(_n text) RETURNS uuid LANGUAGE sql AS $$ SELECT ('00000000-0000-0000-0000-0000000a00' || _n)::uuid $$;
CREATE FUNCTION public.so(_n text) RETURNS uuid LANGUAGE sql SECURITY DEFINER AS $$ SELECT id FROM public.bazaar_supplier_orders WHERE order_id = public.ord(_n) $$;
SELECT public.rehearsal_order('01','live',ARRAY[:'CJ']::uuid[],1000,800,2500);
SELECT public.rehearsal_order('02','sandbox',ARRAY[:'CJ']::uuid[],1000,800,2500);
SELECT public.rehearsal_order('03','live',ARRAY[:'SHOPIFY']::uuid[],1000,800,2500);
SELECT public.rehearsal_order('04','live',ARRAY[:'CJ',:'SHOPIFY']::uuid[],1000,800,2500);
SELECT public.rehearsal_order('05','live',ARRAY[:'CJ']::uuid[],1000,800,2500,'pending_payment');
SELECT public.rehearsal_order('06','live',ARRAY[:'CJ']::uuid[],1000,120,2500);
SELECT public.rehearsal_order('07','live',ARRAY[:'CJ']::uuid[],2900,800,5000);
SELECT public.rehearsal_order('08','live',ARRAY[:'CJ']::uuid[],1000,800,2500);
SELECT public.rehearsal_order('09','live',ARRAY[:'CJ']::uuid[],1000,800,2500);
SELECT public.rehearsal_order('10','live',ARRAY[:'CJ']::uuid[],1000,800,2500);

-- ---- Applying the change switches nothing on ----
SELECT public.c('automatic buying starts off, not paused, with the starting limits', 'SELECT auto_enabled::text || ''/'' || paused::text || ''/'' || per_order_limit_cents || ''/'' || daily_limit_cents FROM public.bazaar_fulfillment_control', 'false/false/5000/20000');
SELECT public.c('no supplier is switched on by applying', 'SELECT count(*) FROM public.bazaar_supplier_automation', '0');
SELECT public.c('no history line is written by applying', 'SELECT count(*) FROM public.bazaar_fulfillment_control_history', '0');
SELECT public.t('the server is told automatic buying is not running', 'service_role', NULL, 'SELECT public.bazaar_fulfillment_running()::text', 'false');
SELECT public.t('while off, a paid real order is not taken', 'service_role', NULL, $$SELECT public.bazaar_auto_claim(public.ord('01'))$$, 'off');
SELECT public.c('and it still waits for manual approval, exactly as today', $$SELECT status FROM public.bazaar_orders WHERE id = public.ord('01')$$, 'awaiting_fulfillment_approval');

-- ---- Who can see and change anything ----
SELECT public.t('visitors cannot read ' || x, 'anon', NULL, 'SELECT count(*)::text FROM public.' || x, 'ERROR: permission denied%'),
       public.t('members cannot read ' || x, 'authenticated', :'BUYER', 'SELECT count(*)::text FROM public.' || x, 'ERROR: permission denied%'),
       public.t('even the Owner''s browser cannot read ' || x || ' directly', 'authenticated', :'OWNER', 'SELECT count(*)::text FROM public.' || x, 'ERROR: permission denied%')
FROM unnest(ARRAY['bazaar_fulfillment_control','bazaar_fulfillment_control_history','bazaar_supplier_automation','bazaar_supplier_capability_checks','bazaar_supplier_orders','bazaar_supplier_payments','bazaar_fulfillment_exceptions']) x;
SELECT public.t('the server cannot change the control directly', 'service_role', NULL, 'UPDATE public.bazaar_fulfillment_control SET auto_enabled = true WHERE id = true RETURNING auto_enabled::text', 'ERROR: permission denied%');
SELECT public.t('the server cannot write a supplier payment directly', 'service_role', NULL, $$INSERT INTO public.bazaar_supplier_payments(supplier_order_id, supplier_id, amount_cents, state) VALUES (gen_random_uuid(), '00000000-0000-0000-0000-000000000201', 1, 'confirmed') RETURNING state$$, 'ERROR: permission denied%');
SELECT public.t('the server cannot switch a supplier on directly', 'service_role', NULL, $$INSERT INTO public.bazaar_supplier_automation(supplier_id, auto_order, auto_pay) VALUES ('00000000-0000-0000-0000-000000000201', true, true) RETURNING auto_pay::text$$, 'ERROR: permission denied%');
SELECT public.t('members cannot ask whether it is running', 'authenticated', :'BUYER', 'SELECT public.bazaar_fulfillment_running()::text', 'ERROR: permission denied%');
SELECT public.t('visitors cannot take an order into fulfillment', 'anon', NULL, $$SELECT public.bazaar_auto_claim(public.ord('01'))$$, 'ERROR: permission denied%');
SELECT public.t('members cannot take an order into fulfillment', 'authenticated', :'BUYER', $$SELECT public.bazaar_auto_claim(public.ord('01'))$$, 'ERROR: permission denied%');
SELECT public.t('the Owner''s browser cannot ask for a supplier payment', 'authenticated', :'OWNER', $$SELECT public.bazaar_auto_reserve_payment(gen_random_uuid(), 100, 'x')$$, 'ERROR: permission denied%');
SELECT public.t('the Owner''s browser cannot record a supplier check', 'authenticated', :'OWNER', $$SELECT public.bazaar_record_supplier_capability('00000000-0000-0000-0000-000000000201', true, true, 100, 'made up')::text$$, 'ERROR: permission denied%');
SELECT public.t('the Owner''s browser cannot mark a supplier order shipped', 'authenticated', :'OWNER', $$SELECT public.bazaar_auto_shipped(gen_random_uuid(), 'USPS', '12345')$$, 'ERROR: permission denied%');
SELECT public.t('the server cannot call the internal exception step', 'service_role', NULL, $$SELECT public.bazaar_fulfillment_note_exception(public.ord('01'), NULL, 'made_up', 'made up', false)::text$$, 'ERROR: permission denied%');
SELECT public.t('the server cannot use the Owner''s settings step', 'service_role', NULL, $$SELECT public.owner_set_bazaar_fulfillment(true, NULL, NULL, NULL, NULL, 'server trying to switch on')::text$$, 'ERROR: Only the Owner can change PB Bazaar fulfillment');

-- ---- The Owner's controls ----
SELECT public.t('an Admin cannot read the fulfillment dashboard', 'authenticated', :'ADMIN', 'SELECT public.owner_bazaar_fulfillment()::text', 'ERROR: Only the Owner can read PB Bazaar fulfillment');
SELECT public.t('an Admin cannot switch automatic buying on', 'authenticated', :'ADMIN', $$SELECT public.owner_set_bazaar_fulfillment(true, NULL, NULL, NULL, NULL, 'admin trying to switch on')::text$$, 'ERROR: Only the Owner can change PB Bazaar fulfillment');
DELETE FROM public.rehearsal_unlocked WHERE user_id = '00000000-0000-0000-0000-00000000000a';
SELECT public.t('an Owner without the staff code unlocked cannot switch it on', 'authenticated', :'OWNER', $$SELECT public.owner_set_bazaar_fulfillment(true, NULL, NULL, NULL, NULL, 'owner without the code')::text$$, 'ERROR: Enter your staff authorization code to continue');
INSERT INTO public.rehearsal_unlocked VALUES ('00000000-0000-0000-0000-00000000000a');
SELECT public.t('a change needs a written note', 'authenticated', :'OWNER', $$SELECT public.owner_set_bazaar_fulfillment(false, NULL, NULL, NULL, NULL, 'short')::text$$, 'ERROR: Write a note of at least 10 characters');
SELECT public.t('it cannot be switched on before a supplier is', 'authenticated', :'OWNER', $$SELECT public.owner_set_bazaar_fulfillment(true, NULL, NULL, NULL, NULL, 'switching on too early')::text$$, 'ERROR: Switch on automatic buying for at least one verified supplier first');
SELECT public.t('a supplier that was never verified cannot be switched on', 'authenticated', :'OWNER', $$SELECT public.owner_set_bazaar_supplier_automation('00000000-0000-0000-0000-000000000201', true, false, 'CJ on without a check')::text$$, 'ERROR: This supplier has not been verified for automatic buying in the last 7 days');
INSERT INTO public.bazaar_supplier_capability_checks(supplier_id, can_order, can_pay, balance_cents, detail, checked_at) VALUES (:'CJ', true, true, 50000, 'old check', now() - interval '8 days');
SELECT public.t('a check older than 7 days does not count', 'authenticated', :'OWNER', $$SELECT public.owner_set_bazaar_supplier_automation('00000000-0000-0000-0000-000000000201', true, true, 'CJ on with a stale check')::text$$, 'ERROR: This supplier has not been verified for automatic buying in the last 7 days');
SELECT public.t('the server records a check: this supplier takes orders but payment is not proven', 'service_role', NULL, $$SELECT (public.bazaar_record_supplier_capability('00000000-0000-0000-0000-000000000201', true, false, NULL, 'Orders accepted; balance payment not confirmed') > 0)::text$$, 'true');
SELECT public.t('automatic paying is refused while payment is not proven', 'authenticated', :'OWNER', $$SELECT public.owner_set_bazaar_supplier_automation('00000000-0000-0000-0000-000000000201', true, true, 'CJ pay without proof')::text$$, 'ERROR: This supplier has not been verified for automatic paying in the last 7 days');
SELECT public.t('automatic paying needs automatic buying', 'authenticated', :'OWNER', $$SELECT public.owner_set_bazaar_supplier_automation('00000000-0000-0000-0000-000000000201', false, true, 'pay without buying')::text$$, 'ERROR: Automatic paying needs automatic buying');
SELECT public.t('a demo supplier can never be switched on', 'authenticated', :'OWNER', $$SELECT public.owner_set_bazaar_supplier_automation('00000000-0000-0000-0000-000000000203', true, false, 'demo supplier on')::text$$, 'ERROR: This supplier is not connected');
SELECT public.t('the Owner switches on automatic buying only, for the verified supplier', 'authenticated', :'OWNER', $$SELECT (r->>'auto_order') || '/' || (r->>'auto_pay') FROM public.owner_set_bazaar_supplier_automation('00000000-0000-0000-0000-000000000201', true, false, 'CJ buying on, paying off') r$$, 'true/false');
SELECT public.t('a limit outside the allowed range is refused', 'authenticated', :'OWNER', $$SELECT public.owner_set_bazaar_fulfillment(true, 50, 5000, 500, 100, 'limit far too low to be real')::text$$, 'ERROR: new row for relation "bazaar_fulfillment_control" violates check constraint%');
SELECT public.t('the Owner switches automatic buying on with limits: $30 an order, $50 in 24 hours, 5% increase, $1 minimum profit', 'authenticated', :'OWNER', $$SELECT public.owner_set_bazaar_fulfillment(true, 3000, 5000, 500, 100, 'Rehearsal: switching automatic buying on')::text$$, 'true');
SELECT public.c('both changes are kept with their notes', $$SELECT count(*)::text || '/' || string_agg(action, ',' ORDER BY id) FROM public.bazaar_fulfillment_control_history$$, '2/supplier,settings');

-- ---- Which orders are taken ----
SELECT public.t('a test order is never sent to a supplier', 'service_role', NULL, $$SELECT public.bazaar_auto_claim(public.ord('02'))$$, 'test_order');
SELECT public.t('an unpaid order is never taken', 'service_role', NULL, $$SELECT public.bazaar_auto_claim(public.ord('05'))$$, 'not_waiting');
SELECT public.t('an order from a supplier that is not switched on is left for manual approval', 'service_role', NULL, $$SELECT public.bazaar_auto_claim(public.ord('03'))$$, 'supplier_not_automatic');
SELECT public.t('asking again gives the same answer', 'service_role', NULL, $$SELECT public.bazaar_auto_claim(public.ord('03'))$$, 'supplier_not_automatic');
SELECT public.c('staff are told once, and the order still waits for manual approval', $$SELECT (SELECT count(*) FROM public.bazaar_fulfillment_exceptions WHERE order_id = public.ord('03'))::text || '/' || (SELECT status FROM public.bazaar_orders WHERE id = public.ord('03'))$$, '1/awaiting_fulfillment_approval');
SELECT public.t('an order with items from two suppliers is left for manual approval', 'service_role', NULL, $$SELECT public.bazaar_auto_claim(public.ord('04'))$$, 'mixed_suppliers');
SELECT public.t('a paid real order from the switched-on supplier is taken', 'service_role', NULL, $$SELECT public.bazaar_auto_claim(public.ord('01'))$$, 'claimed');
SELECT public.t('taking it again does nothing', 'service_role', NULL, $$SELECT public.bazaar_auto_claim(public.ord('01'))$$, 'already_claimed');
SELECT public.c('exactly one supplier order exists, with our reference, and the order is approved for fulfillment', $$SELECT count(*)::text || '/' || min(s.reference) || '/' || min(s.stage) || '/' || (SELECT status FROM public.bazaar_orders WHERE id = public.ord('01')) || '/' || (SELECT min(f.status) FROM public.bazaar_order_item_fulfillments f JOIN public.bazaar_order_items i ON i.id = f.order_item_id WHERE i.order_id = public.ord('01')) FROM public.bazaar_supplier_orders s WHERE s.order_id = public.ord('01')$$, '1/PB-BZR-BZ-REH0000001/claimed/fulfillment_authorized/authorized');
SELECT public.c('a second supplier order for the same order cannot exist, whoever writes it', $$INSERT INTO public.bazaar_supplier_orders(order_id, supplier_id, reference, quoted_cost_cents, expected_profit_cents) VALUES (public.ord('01'), '00000000-0000-0000-0000-000000000201', 'PB-BZR-SECOND-ONE', 1000, 800) RETURNING stage$$, 'ERROR: duplicate key value violates unique constraint "bazaar_supplier_orders_order_id_supplier_id_key"');

-- ---- Placing and paying ----
SELECT public.t('money cannot be asked for before the supplier accepted the order', 'service_role', NULL, $$SELECT public.bazaar_auto_reserve_payment(public.so('01'), 1000, 'PAY1')$$, 'order_not_open');
SELECT public.t('the supplier accepted the order', 'service_role', NULL, $$SELECT public.bazaar_auto_placed(public.so('01'), 'CJ1001', 'SD1001')$$, 'placed');
SELECT public.t('recording that again is harmless', 'service_role', NULL, $$SELECT public.bazaar_auto_placed(public.so('01'), 'CJ1001', 'SD1001')$$, 'placed');
SELECT public.t('a different supplier order cannot replace the recorded one', 'service_role', NULL, $$SELECT public.bazaar_auto_placed(public.so('01'), 'CJ9999', 'SD9999')$$, 'ERROR: SUPPLIER_REF_MISMATCH: a different supplier order is already recorded');
SELECT public.t('while automatic paying is off for the supplier, nothing is paid', 'service_role', NULL, $$SELECT public.bazaar_auto_reserve_payment(public.so('01'), 1000, 'PAY1')$$, 'pay_not_enabled');
SELECT public.c('the order is held, staff are told once, and no payment exists', $$SELECT (SELECT held_reason FROM public.bazaar_supplier_orders WHERE id = public.so('01')) || '/' || (SELECT count(*) FROM public.bazaar_fulfillment_exceptions WHERE order_id = public.ord('01') AND resolved_at IS NULL)::text || '/' || (SELECT count(*) FROM public.bazaar_supplier_payments)::text$$, 'pay_not_enabled/1/0');
SELECT public.t('a held order asks for no money', 'service_role', NULL, $$SELECT public.bazaar_auto_reserve_payment(public.so('01'), 1000, 'PAY1')$$, 'order_not_open');
SELECT public.t('the server proves the supplier can be paid', 'service_role', NULL, $$SELECT (public.bazaar_record_supplier_capability('00000000-0000-0000-0000-000000000201', true, true, 50000, 'Orders accepted; balance $500.00 readable; balance payment allowed') > 0)::text$$, 'true');
SELECT public.t('the Owner switches automatic paying on for it', 'authenticated', :'OWNER', $$SELECT (r->>'auto_order') || '/' || (r->>'auto_pay') FROM public.owner_set_bazaar_supplier_automation('00000000-0000-0000-0000-000000000201', true, true, 'CJ paying on after the check') r$$, 'true/true');
SELECT public.t('an Admin cannot resolve an exception', 'authenticated', :'ADMIN', $$SELECT public.owner_resolve_bazaar_exception((SELECT 1::bigint), 'admin trying to resolve it', true)$$, 'ERROR: Only the Owner can resolve a fulfillment exception');
SELECT public.c('(rehearsal: the exception to resolve)', $$CREATE FUNCTION public.ex(_n text, _code text) RETURNS bigint LANGUAGE sql SECURITY DEFINER AS $f$ SELECT id FROM public.bazaar_fulfillment_exceptions WHERE order_id = public.ord(_n) AND code = _code AND resolved_at IS NULL $f$; SELECT 'ok'$$, 'ok');
SELECT public.t('the Owner resolves it and lets the automation continue', 'authenticated', :'OWNER', $$SELECT public.owner_resolve_bazaar_exception(public.ex('01','pay_not_enabled'), 'Paying is on now, continue', true)$$, 'resolved_retry');

DELETE FROM public.rehearsal_unlocked WHERE user_id = '00000000-0000-0000-0000-00000000000a';
SELECT public.t('an Owner pauses in one step, without the staff code', 'authenticated', :'OWNER', $$SELECT public.owner_pause_bazaar_fulfillment(true, 'Emergency pause in the rehearsal')::text$$, 'true');
SELECT public.t('while paused, no money is asked for', 'service_role', NULL, $$SELECT public.bazaar_auto_reserve_payment(public.so('01'), 1000, 'PAY1')$$, 'off');
SELECT public.t('while paused, no new order is taken', 'service_role', NULL, $$SELECT public.bazaar_auto_claim(public.ord('06'))$$, 'off');
SELECT public.t('resuming needs the staff code', 'authenticated', :'OWNER', $$SELECT public.owner_pause_bazaar_fulfillment(false, 'Resuming without the code')::text$$, 'ERROR: Enter your staff authorization code to continue');
INSERT INTO public.rehearsal_unlocked VALUES ('00000000-0000-0000-0000-00000000000a');
SELECT public.t('the Owner resumes', 'authenticated', :'OWNER', $$SELECT public.owner_pause_bazaar_fulfillment(false, 'Rehearsal: resume after the pause')::text$$, 'false');

SELECT public.t('a charge above the per-order limit is refused', 'service_role', NULL, $$SELECT public.bazaar_auto_reserve_payment(public.so('01'), 3500, 'PAY1')$$, 'over_order_limit');
SELECT public.t('(the Owner lets it continue)', 'authenticated', :'OWNER', $$SELECT public.owner_resolve_bazaar_exception(public.ex('01','over_order_limit'), 'Supplier corrected the amount', true)$$, 'resolved_retry');
SELECT public.t('a charge more than 5% above the checkout cost is refused as a price increase', 'service_role', NULL, $$SELECT public.bazaar_auto_reserve_payment(public.so('01'), 1051, 'PAY1')$$, 'price_increase');
SELECT public.t('(the Owner lets it continue)', 'authenticated', :'OWNER', $$SELECT public.owner_resolve_bazaar_exception(public.ex('01','price_increase'), 'Supplier corrected the amount', true)$$, 'resolved_retry');
SELECT public.t('a charge within every rule is reserved', 'service_role', NULL, $$SELECT public.bazaar_auto_reserve_payment(public.so('01'), 1050, 'PAY1')$$, 'reserved');
SELECT public.t('asking again never reserves or pays twice', 'service_role', NULL, $$SELECT public.bazaar_auto_reserve_payment(public.so('01'), 1050, 'PAY1')$$, 'already_reserved');
SELECT public.t('a different amount for a payment already started is never paid: it is held for a person', 'service_role', NULL, $$SELECT public.bazaar_auto_reserve_payment(public.so('01'), 1049, 'PAY1')$$, 'amount_changed');
SELECT public.t('(the Owner lets it continue with the original amount)', 'authenticated', :'OWNER', $$SELECT public.owner_resolve_bazaar_exception(public.ex('01','amount_changed'), 'Supplier confirmed the original amount', true)$$, 'resolved_retry');
SELECT public.t('the server can say "look again in an hour"', 'service_role', NULL, $$SELECT coalesce(public.bazaar_auto_wait(public.so('01'), 60)::text, 'waiting')$$, 'waiting');
SELECT public.c('waiting is not a failure and holds nothing', $$SELECT attempts::text || '/' || (next_attempt_at > now() + interval '59 minutes')::text || '/' || coalesce(held_reason, 'not held') FROM public.bazaar_supplier_orders WHERE id = public.so('01')$$, '0/true/not held');
SELECT public.c('one payment line, for the exact amount', $$SELECT count(*)::text || '/' || min(amount_cents) || '/' || min(state) FROM public.bazaar_supplier_payments WHERE supplier_order_id = public.so('01')$$, '1/1050/reserved');
SELECT public.t('the supplier confirms it was paid', 'service_role', NULL, $$SELECT public.bazaar_auto_payment_confirmed(public.so('01'))$$, 'paid');
SELECT public.t('confirming again changes nothing', 'service_role', NULL, $$SELECT public.bazaar_auto_payment_confirmed(public.so('01'))$$, 'already_paid');
SELECT public.t('a paid order can never be paid again', 'service_role', NULL, $$SELECT public.bazaar_auto_reserve_payment(public.so('01'), 1050, 'PAY1')$$, 'already_paid');
SELECT public.c('a second payment line for the same supplier order cannot exist, whoever writes it', $$INSERT INTO public.bazaar_supplier_payments(supplier_order_id, supplier_id, amount_cents, state) VALUES (public.so('01'), '00000000-0000-0000-0000-000000000201', 1050, 'reserved') RETURNING state$$, 'ERROR: duplicate key value violates unique constraint "bazaar_supplier_payments_pkey"');

SELECT public.t('(order 06 is taken and accepted by the supplier)', 'service_role', NULL, $$SELECT public.bazaar_auto_claim(public.ord('06')) || '/' || public.bazaar_auto_placed(public.so('06'), 'CJ1006', 'SD1006')$$, 'claimed/placed');
SELECT public.t('a charge that would leave less than the minimum profit is refused', 'service_role', NULL, $$SELECT public.bazaar_auto_reserve_payment(public.so('06'), 1040, 'PAY6')$$, 'unprofitable');
SELECT public.t('a payment that was never reserved cannot be confirmed', 'service_role', NULL, $$SELECT public.bazaar_auto_payment_confirmed(public.so('06'))$$, 'ERROR: NO_RESERVED_PAYMENT: nothing was reserved for this supplier order');
SELECT public.t('the Owner closes that exception and keeps the order with staff', 'authenticated', :'OWNER', $$SELECT public.owner_resolve_bazaar_exception(public.ex('06','unprofitable'), 'Staff will handle this order by hand', false)$$, 'resolved');
SELECT public.c('the order stays held for staff', $$SELECT held_reason FROM public.bazaar_supplier_orders WHERE id = public.so('06')$$, 'unprofitable');

-- ---- The 24-hour spending limit ($50) ----
SELECT public.t('(orders 07, 09 and 10 are taken and accepted)', 'service_role', NULL, $$SELECT public.bazaar_auto_claim(public.ord('07')) || public.bazaar_auto_placed(public.so('07'), 'CJ1007', 'SD1007') || public.bazaar_auto_claim(public.ord('09')) || public.bazaar_auto_placed(public.so('09'), 'CJ1009', 'SD1009') || public.bazaar_auto_claim(public.ord('10')) || public.bazaar_auto_placed(public.so('10'), 'CJ1010', 'SD1010')$$, 'claimedplacedclaimedplacedclaimedplaced');
SELECT public.t('$29.00 fits under the limit after the $10.50 already spent', 'service_role', NULL, $$SELECT public.bazaar_auto_reserve_payment(public.so('07'), 2900, 'PAY7')$$, 'reserved');
SELECT public.t('$10.50 more reaches the limit exactly and is allowed', 'service_role', NULL, $$SELECT public.bazaar_auto_reserve_payment(public.so('10'), 1050, 'PAY10')$$, 'reserved');
SELECT public.t('the next order would pass the limit and waits', 'service_role', NULL, $$SELECT public.bazaar_auto_reserve_payment(public.so('09'), 1000, 'PAY9')$$, 'over_daily_limit');
SELECT public.t('asking again gives the same answer', 'service_role', NULL, $$SELECT public.bazaar_auto_reserve_payment(public.so('09'), 1000, 'PAY9')$$, 'over_daily_limit');
SELECT public.c('it is not held (it will be tried later), staff are told once, and it has no payment', $$SELECT coalesce((SELECT held_reason FROM public.bazaar_supplier_orders WHERE id = public.so('09')), 'not held') || '/' || (SELECT count(*) FROM public.bazaar_fulfillment_exceptions WHERE order_id = public.ord('09'))::text || '/' || (SELECT count(*) FROM public.bazaar_supplier_payments WHERE supplier_order_id = public.so('09'))::text$$, 'not held/1/0');
SELECT public.t('the supplier definitely refused order 10''s payment (balance too low): staff are told', 'service_role', NULL, $$SELECT public.bazaar_auto_payment_refused(public.so('10'), 'insufficient_funds', 'The supplier balance is too low to pay this order.')::text$$, 'true');
SELECT public.c('its reservation is given back and the order is held', $$SELECT (SELECT state FROM public.bazaar_supplier_payments WHERE supplier_order_id = public.so('10')) || '/' || (SELECT held_reason FROM public.bazaar_supplier_orders WHERE id = public.so('10'))$$, 'released/insufficient_funds');
SELECT public.t('the money given back makes room for the waiting order', 'service_role', NULL, $$SELECT public.bazaar_auto_reserve_payment(public.so('09'), 1000, 'PAY9')$$, 'reserved');
SELECT public.t('the Owner tops up the supplier and lets order 10 continue', 'authenticated', :'OWNER', $$SELECT public.owner_resolve_bazaar_exception(public.ex('10','insufficient_funds'), 'Supplier balance topped up', true)$$, 'resolved_retry');
SELECT public.t('order 10 now passes the limit again and waits', 'service_role', NULL, $$SELECT public.bazaar_auto_reserve_payment(public.so('10'), 1050, 'PAY10')$$, 'over_daily_limit');
SELECT public.t('the Owner raises the 24-hour limit to $200', 'authenticated', :'OWNER', $$SELECT public.owner_set_bazaar_fulfillment(true, 3000, 20000, 500, 100, 'Rehearsal: raising the daily limit')::text$$, 'true');
SELECT public.t('order 10 is reserved again', 'service_role', NULL, $$SELECT public.bazaar_auto_reserve_payment(public.so('10'), 1050, 'PAY10B')$$, 'reserved');
SELECT public.c('still exactly one payment line for order 10', $$SELECT count(*)::text || '/' || min(state) FROM public.bazaar_supplier_payments WHERE supplier_order_id = public.so('10')$$, '1/reserved');

-- ---- An order that is cancelled or refunded before the supplier is paid ----
SELECT public.t('(order 08 is taken and accepted)', 'service_role', NULL, $$SELECT public.bazaar_auto_claim(public.ord('08')) || public.bazaar_auto_placed(public.so('08'), 'CJ1008', 'SD1008')$$, 'claimedplaced');
UPDATE public.bazaar_orders SET status = 'canceled' WHERE id = public.ord('08');
SELECT public.t('a cancelled order is never paid for', 'service_role', NULL, $$SELECT public.bazaar_auto_reserve_payment(public.so('08'), 1000, 'PAY8')$$, 'order_not_open');
SELECT public.c('it is held and has no payment', $$SELECT (SELECT held_reason FROM public.bazaar_supplier_orders WHERE id = public.so('08')) || '/' || (SELECT count(*) FROM public.bazaar_supplier_payments WHERE supplier_order_id = public.so('08'))::text$$, 'order_not_open/0');

-- ---- Shipping, tracking and the customer notice ----
SELECT public.t('an unpaid supplier order cannot ship', 'service_role', NULL, $$SELECT public.bazaar_auto_shipped(public.so('07'), 'USPS', '9400111899223344')$$, 'ERROR: NOT_PAID: only a paid supplier order can ship (it is payment_ready)');
SELECT public.t('the supplier shipped the paid order', 'service_role', NULL, $$SELECT public.bazaar_auto_shipped(public.so('01'), 'USPS', '9400111899223344')$$, 'shipped');
SELECT public.c('the customer''s order is shipped with the tracking number, marked as automatic', $$SELECT (SELECT status FROM public.bazaar_orders WHERE id = public.ord('01')) || '/' || (SELECT carrier || ' ' || tracking_number || ' ' || shipped_by FROM public.bazaar_order_shipments WHERE order_id = public.ord('01')) || '/' || (SELECT min(f.status) FROM public.bazaar_order_item_fulfillments f JOIN public.bazaar_order_items i ON i.id = f.order_item_id WHERE i.order_id = public.ord('01'))$$, 'shipped/USPS 9400111899223344 00000000-0000-0000-0000-000000000000/fulfilled');
SELECT public.c('the customer is told once, with a notice of an accepted type', $$SELECT count(*)::text || '/' || min(type) FROM public.notifications WHERE user_id = '00000000-0000-0000-0000-000000000006' AND body LIKE 'Your PB Bazaar order BZ-REH0000001 has shipped with USPS (tracking 9400111899223344).'$$, '1/order');
SELECT public.t('hearing about the shipment again changes nothing', 'service_role', NULL, $$SELECT public.bazaar_auto_shipped(public.so('01'), 'USPS', '9400111899223344')$$, 'already_shipped');
SELECT public.c('and the customer is not told twice', $$SELECT count(*)::text FROM public.notifications WHERE user_id = '00000000-0000-0000-0000-000000000006' AND body LIKE '%BZ-REH0000001 has shipped%'$$, '1');
SELECT public.t('an order that has not shipped cannot be delivered', 'service_role', NULL, $$SELECT public.bazaar_auto_delivered(public.so('07'))$$, 'ERROR: NOT_SHIPPED');
SELECT public.t('the carrier delivered it', 'service_role', NULL, $$SELECT public.bazaar_auto_delivered(public.so('01'))$$, 'delivered');
SELECT public.t('hearing that again changes nothing', 'service_role', NULL, $$SELECT public.bazaar_auto_delivered(public.so('01'))$$, 'already_delivered');
SELECT public.c('the customer''s order is delivered and the customer was told', $$SELECT (SELECT status FROM public.bazaar_orders WHERE id = public.ord('01')) || '/' || (SELECT (delivered_at IS NOT NULL)::text FROM public.bazaar_order_shipments WHERE order_id = public.ord('01')) || '/' || (SELECT count(*) FROM public.notifications WHERE body = 'Your PB Bazaar order BZ-REH0000001 was delivered.')::text$$, 'delivered/true/1');
SELECT public.c('(rehearsal: the notifications table starts refusing everything)', $$CREATE FUNCTION public.t_refuse() RETURNS trigger LANGUAGE plpgsql AS $x$ BEGIN RAISE EXCEPTION 'notifications are down'; END $x$; CREATE TRIGGER t_refuse BEFORE INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION public.t_refuse(); SELECT 'ok'$$, 'ok');
SELECT public.t('(order 07 is paid)', 'service_role', NULL, $$SELECT public.bazaar_auto_payment_confirmed(public.so('07'))$$, 'paid');
SELECT public.t('a failed customer notice never blocks the shipment', 'service_role', NULL, $$SELECT public.bazaar_auto_shipped(public.so('07'), 'UPS', '1Z999AA10123456784')$$, 'shipped');
DROP TRIGGER t_refuse ON public.notifications; DROP FUNCTION public.t_refuse();

-- ---- A supplier that cannot be reached ----
SELECT public.c('seven failed tries tell no one and hold nothing', $$SELECT bool_or(public.bazaar_auto_attempt_failed(public.so('09'), 'timeout', 5))::text || '/' || coalesce((SELECT held_reason FROM public.bazaar_supplier_orders WHERE id = public.so('09')), 'not held') FROM generate_series(1, 7)$$, 'false/not held');
SELECT public.t('the eighth failed try tells staff once', 'service_role', NULL, $$SELECT public.bazaar_auto_attempt_failed(public.so('09'), 'timeout', 5)::text$$, 'true');
SELECT public.c('and the order is held for staff', $$SELECT held_reason || '/' || attempts FROM public.bazaar_supplier_orders WHERE id = public.so('09')$$, 'fulfillment_failed/8');
SELECT public.t('the server reports that the supplier has no stock for order 10: staff are told and it is held', 'service_role', NULL, $$SELECT public.bazaar_auto_exception(public.so('10'), 'inventory_unavailable', 'The supplier no longer has this item in stock.')::text$$, 'true');
SELECT public.t('reporting the same problem again tells no one', 'service_role', NULL, $$SELECT public.bazaar_auto_exception(public.so('10'), 'inventory_unavailable', 'The supplier no longer has this item in stock.')::text$$, 'false');

-- ---- A supplier that stops being able to take payment or orders ----
SELECT public.t('a new check finds payment is no longer possible', 'service_role', NULL, $$SELECT (public.bazaar_record_supplier_capability('00000000-0000-0000-0000-000000000201', true, false, 0, 'Balance payment is restricted for this account') > 0)::text$$, 'true');
SELECT public.c('automatic paying is switched off at once; buying stays on', $$SELECT auto_order::text || '/' || auto_pay::text FROM public.bazaar_supplier_automation WHERE supplier_id = '00000000-0000-0000-0000-000000000201'$$, 'true/false');
SELECT public.t('a new check finds the supplier takes no orders', 'service_role', NULL, $$SELECT (public.bazaar_record_supplier_capability('00000000-0000-0000-0000-000000000201', false, false, NULL, 'The supplier connection failed') > 0)::text$$, 'true');
SELECT public.c('automatic buying is switched off at once too', $$SELECT auto_order::text || '/' || auto_pay::text FROM public.bazaar_supplier_automation WHERE supplier_id = '00000000-0000-0000-0000-000000000201'$$, 'false/false');
SELECT public.rehearsal_order('11','live',ARRAY[:'CJ']::uuid[],1000,800,2500);
SELECT public.t('new orders from it go back to manual approval', 'service_role', NULL, $$SELECT public.bazaar_auto_claim(public.ord('11'))$$, 'supplier_not_automatic');
SELECT public.c('a recorded check can never be altered or removed', $$DELETE FROM public.bazaar_supplier_capability_checks WHERE supplier_id IS NOT NULL RETURNING detail$$, 'ERROR: PB Bazaar fulfillment history cannot be changed or removed');
SELECT public.c('the settings history can never be altered', $$UPDATE public.bazaar_fulfillment_control_history SET note = 'rewritten afterwards' WHERE id > 0 RETURNING note$$, 'ERROR: PB Bazaar fulfillment history cannot be changed or removed');

-- ---- The Owner's dashboard: real orders only ----
SELECT public.t('revenue, tax and paid orders count the nine paid real orders, never the test or unpaid one', 'authenticated', :'OWNER', $$SELECT (r->'money'->>'paid_orders') || '/' || (r->'money'->>'revenue_cents') || '/' || (r->'money'->>'tax_cents') FROM public.owner_bazaar_fulfillment() r$$, '9/29500/900');
SELECT public.t('supplier money: $39.50 paid (orders 01 and 07), $20.50 reserved (09 and 10), all inside the last 24 hours', 'authenticated', :'OWNER', $$SELECT (r->'money'->>'supplier_paid_cents') || '/' || (r->'money'->>'supplier_reserved_cents') || '/' || (r->'money'->>'spent_24h_cents') || '/' || (r->'money'->>'automatic_revenue_cents') FROM public.owner_bazaar_fulfillment() r$$, '3950/2050/6000/8500');
SELECT public.t('fulfillment status: one delivered, one shipped, four held; three wait for manual approval', 'authenticated', :'OWNER', $$SELECT (r->'stages'->>'delivered') || '/' || (r->'stages'->>'shipped') || '/' || (r->'stages'->>'held') || '/' || (r->>'waiting_manual') FROM public.owner_bazaar_fulfillment() r$$, '1/1/4/3');
SELECT public.t('open exceptions are listed with the order number', 'authenticated', :'OWNER', $$SELECT jsonb_array_length(r->'exceptions')::text || '/' || (SELECT string_agg(DISTINCT e->>'code', ',' ORDER BY e->>'code') FROM jsonb_array_elements(r->'exceptions') e) FROM public.owner_bazaar_fulfillment() r$$, '8/fulfillment_failed,inventory_unavailable,mixed_suppliers,order_not_open,over_daily_limit,supplier_not_automatic');
SELECT public.t('the dashboard shows the limits and each connected supplier with its latest check, never the demo supplier', 'authenticated', :'OWNER', $$SELECT (r->'control'->>'daily_limit_cents') || '/' || jsonb_array_length(r->'suppliers')::text || '/' || (SELECT e->'check'->>'can_order' FROM jsonb_array_elements(r->'suppliers') e WHERE e->>'kind' = 'cj') FROM public.owner_bazaar_fulfillment() r$$, '20000/2/false');
CREATE FUNCTION public.exr() RETURNS bigint LANGUAGE sql SECURITY DEFINER AS $f$ SELECT min(id) FROM public.bazaar_fulfillment_exceptions WHERE resolved_at IS NOT NULL $f$;
SELECT public.t('a resolved exception cannot be resolved twice', 'authenticated', :'OWNER', $$SELECT public.owner_resolve_bazaar_exception(public.exr(), 'Trying to resolve it a second time', false)$$, 'already_resolved');
