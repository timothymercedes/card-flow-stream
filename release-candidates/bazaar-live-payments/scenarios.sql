-- Invented accounts, catalog and orders only; the shared database is never used.
\set OWNER '00000000-0000-0000-0000-00000000000a'
\set ADMIN '00000000-0000-0000-0000-00000000000b'
\set BUYER '00000000-0000-0000-0000-000000000006'
CREATE FUNCTION pg_temp.new_order(_id text, _env text, _subtotal int, _tax int, _state text) RETURNS text LANGUAGE sql AS $$
  SELECT format($q$INSERT INTO public.bazaar_orders(id,buyer_id,store_id,source,environment,currency,subtotal_cents,tax_cents,total_cents,tax_calculation_status,tax_provider,tax_jurisdiction,tax_state,shipping_region,shipping_country)
    VALUES ('00000000-0000-0000-0000-0000000%s','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000100','buy_now',%L,'usd',%s,%s,%s,'quoted_verified','stripe_tax','US-%s-10001',%L,%L,'US') RETURNING environment$q$,
    _id, _env, _subtotal, _tax, _subtotal + _tax, _state, _state, _state) $$;
CREATE FUNCTION pg_temp.add_line(_order text, _variant text, _qty int, _unit int) RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.bazaar_order_items(order_id,product_id,variant_id,title,variant_label,quantity,unit_price_cents,line_total_cents)
  SELECT ('00000000-0000-0000-0000-0000000' || _order)::uuid, v.product_id, v.id, 'Desk Lamp', 'Blue', _qty, _unit, _qty * _unit FROM public.bazaar_product_variants v WHERE v.id = ('00000000-0000-0000-0000-000000000' || _variant)::uuid;
  INSERT INTO public.bazaar_order_private_details(order_id,stripe_checkout_session_id,idempotency_key) VALUES (('00000000-0000-0000-0000-0000000' || _order)::uuid, 'cs_' || _order, 'idem_' || _order) $$;

-- ---- Applying the change opens nothing ----
SELECT public.c('the switch starts off', 'SELECT live_enabled::text FROM public.bazaar_payment_release', 'false');
SELECT public.c('no history line is written by applying', 'SELECT count(*) FROM public.bazaar_payment_release_history', '0');
SELECT public.t('with the switch off, the server itself cannot create a real PB Bazaar order', 'service_role', NULL, pg_temp.new_order('08101','live',2500,200,'NY'), 'ERROR: BAZAAR_LIVE_NOT_RELEASED: real PB Bazaar payments are not open');
SELECT public.t('test orders are created exactly as before', 'service_role', NULL, pg_temp.new_order('08102','sandbox',2500,200,'NY'), 'sandbox');
SELECT public.t('an order with any other environment is still refused', 'service_role', NULL, pg_temp.new_order('08103','production',2500,200,'NY'), 'ERROR: new row for relation "bazaar_orders" violates check constraint "bazaar_orders_environment_check"');
SELECT public.t('a test order can never be turned into a real one', 'service_role', NULL, $$UPDATE public.bazaar_orders SET environment='live' WHERE id='00000000-0000-0000-0000-000000008102' RETURNING environment$$, 'ERROR: BAZAAR_ENVIRONMENT_FIXED: a PB Bazaar order cannot change between test and real');

-- ---- Who can see and change the switch ----
SELECT public.t('visitors cannot read the switch', 'anon', NULL, 'SELECT live_enabled::text FROM public.bazaar_payment_release', 'ERROR: permission denied%');
SELECT public.t('members cannot read the switch', 'authenticated', :'BUYER', 'SELECT live_enabled::text FROM public.bazaar_payment_release', 'ERROR: permission denied%');
SELECT public.t('members cannot change the switch directly', 'authenticated', :'BUYER', 'UPDATE public.bazaar_payment_release SET live_enabled=true RETURNING live_enabled::text', 'ERROR: permission denied%');
SELECT public.t('the server cannot change the switch directly', 'service_role', NULL, 'UPDATE public.bazaar_payment_release SET live_enabled=true RETURNING live_enabled::text', 'ERROR: permission denied%');
SELECT public.t('visitors cannot ask whether real payments are open', 'anon', NULL, 'SELECT public.bazaar_live_payments_enabled()::text', 'ERROR: permission denied%');
SELECT public.t('members cannot ask whether real payments are open', 'authenticated', :'BUYER', 'SELECT public.bazaar_live_payments_enabled()::text', 'ERROR: permission denied%');
SELECT public.t('the server can ask, and the answer is no', 'service_role', NULL, 'SELECT public.bazaar_live_payments_enabled()::text', 'false');
SELECT public.t('visitors cannot open real payments', 'anon', NULL, $$SELECT public.owner_set_bazaar_live_payments(true, 'trying to open it')::text$$, 'ERROR: permission denied%');
SELECT public.t('a member cannot open real payments', 'authenticated', :'BUYER', $$SELECT public.owner_set_bazaar_live_payments(true, 'trying to open it')::text$$, 'ERROR: Only the Owner can open or close PB Bazaar payments');
SELECT public.t('an administrator cannot open real payments', 'authenticated', :'ADMIN', $$SELECT public.owner_set_bazaar_live_payments(true, 'trying to open it')::text$$, 'ERROR: Only the Owner can open or close PB Bazaar payments');
SELECT public.t('an administrator cannot read the release figures', 'authenticated', :'ADMIN', 'SELECT public.owner_bazaar_payment_release()::text', 'ERROR: Only the Owner can read the PB Bazaar payment release');
DELETE FROM public.rehearsal_unlocked;
SELECT public.t('the Owner without the personal staff code unlocked cannot open real payments, even by calling the step directly', 'authenticated', :'OWNER', $$SELECT public.owner_set_bazaar_live_payments(true, 'Owner session with the code locked')::text$$, 'ERROR: Enter your staff authorization code to continue');
INSERT INTO public.rehearsal_unlocked VALUES ('00000000-0000-0000-0000-00000000000a');
SELECT public.t('the Owner must write a note', 'authenticated', :'OWNER', $$SELECT public.owner_set_bazaar_live_payments(true, 'short')::text$$, 'ERROR: Write a note of at least 10 characters');
SELECT public.c('refused attempts changed nothing', $$SELECT live_enabled::text || '/' || (SELECT count(*) FROM public.bazaar_payment_release_history) FROM public.bazaar_payment_release$$, 'false/0');

-- ---- Tax Center before any real PB Bazaar sale ----
SELECT public.t('Tax Center still counts the paid Marketplace order and no test PB Bazaar order', 'authenticated', :'OWNER', $$SELECT sales_cents || '/' || transactions || '/' || tax_collected_cents FROM public.owner_tax_nexus_progress() WHERE code='NY'$$, '2500/1/200');
SELECT public.t('an administrator still cannot read tax figures', 'authenticated', :'ADMIN', $$SELECT count(*)::text FROM public.owner_tax_nexus_progress()$$, 'ERROR: Only the Owner can read tax figures');

-- ---- The Owner opens real payments ----
SELECT public.t('the Owner opens real payments with a note', 'authenticated', :'OWNER', $$SELECT public.owner_set_bazaar_live_payments(true, 'Rehearsal: opening real PB Bazaar payments')::text$$, 'true');
SELECT public.c('the change is kept with who made it', $$SELECT live_enabled::text || '/' || changed_by FROM public.bazaar_payment_release_history ORDER BY id DESC LIMIT 1$$, 'true/00000000-0000-0000-0000-00000000000a');
SELECT public.t('the Owner sees the switch on and no real sales yet', 'authenticated', :'OWNER', $$SELECT (r->>'live_enabled') || '/' || (r->>'real_paid_orders') || '/' || (r->>'real_paid_cents') FROM public.owner_bazaar_payment_release() r$$, 'true/0/0');
SELECT public.t('the server can now create a real order', 'service_role', NULL, pg_temp.new_order('08201','live',5000,400,'NY'), 'live');
SELECT public.t('a real order can never be turned into a test order', 'service_role', NULL, $$UPDATE public.bazaar_orders SET environment='sandbox' WHERE id='00000000-0000-0000-0000-000000008201' RETURNING environment$$, 'ERROR: BAZAAR_ENVIRONMENT_FIXED%');
SELECT public.t('other changes to an order still work', 'service_role', NULL, $$UPDATE public.bazaar_orders SET shipping_name='Buyer' WHERE id='00000000-0000-0000-0000-000000008201' RETURNING shipping_name$$, 'Buyer');
SELECT public.t('members still cannot create any PB Bazaar order themselves', 'authenticated', :'BUYER', pg_temp.new_order('08202','live',2500,200,'NY'), 'ERROR:%');

-- The live hold and settlement steps, unchanged, on a real order.
SELECT pg_temp.add_line('08201', '120', 2, 2500);
SELECT public.t('the existing stock hold works for a real order', 'service_role', NULL, $$SELECT public.bazaar_reserve_order_inventory('00000000-0000-0000-0000-000000008201', date_trunc('second', now()) + interval '31 minutes')::text$$, 'true');
SELECT public.t('a wrong amount is still refused for a real order', 'service_role', NULL, $$SELECT public.bazaar_settle_order('00000000-0000-0000-0000-000000008201', 5399, 'usd', 'cs_08201', 'pi_08201')$$, 'ERROR: AMOUNT_MISMATCH%');
SELECT public.t('the existing settlement step marks the real order paid for the exact total', 'service_role', NULL, $$SELECT public.bazaar_settle_order('00000000-0000-0000-0000-000000008201', 5400, 'usd', 'cs_08201', 'pi_08201')$$, 'awaiting_fulfillment_approval');
SELECT public.t('a repeated payment notice changes nothing', 'service_role', NULL, $$SELECT public.bazaar_settle_order('00000000-0000-0000-0000-000000008201', 5400, 'usd', 'cs_08201', 'pi_08201')$$, 'awaiting_fulfillment_approval');
SELECT public.c('stock went down once, by the two units sold', $$SELECT quantity::text FROM public.bazaar_product_variants WHERE id='00000000-0000-0000-0000-000000000120'$$, '18');
-- Hidden test products are for test orders only.
SELECT public.t('(a real order for a hidden test product is created)', 'service_role', NULL, pg_temp.new_order('08203','live',1000,80,'NY'), 'live');
SELECT pg_temp.add_line('08203', '121', 1, 1000);
SELECT public.t('a hidden test product can never be held for a real order', 'service_role', NULL, $$SELECT public.bazaar_reserve_order_inventory('00000000-0000-0000-0000-000000008203', date_trunc('second', now()) + interval '31 minutes')::text$$, 'ERROR: PRODUCT_NOT_SELLABLE%');

-- ---- Tax Center with a real PB Bazaar sale ----
SELECT public.t('the paid real PB Bazaar order is counted in New York; the unpaid one and the test one are not', 'authenticated', :'OWNER', $$SELECT sales_cents || '/' || transactions || '/' || tax_collected_cents FROM public.owner_tax_nexus_progress() WHERE code='NY'$$, '7500/2/600');
SELECT public.t('the Owner figures show the one real paid order', 'authenticated', :'OWNER', $$SELECT (r->>'real_paid_orders') || '/' || (r->>'real_paid_cents') || '/' || (r->>'real_unpaid_open') FROM public.owner_bazaar_payment_release() r$$, '1/5400/1');
SELECT public.t('(a real order to Texas is paid, then cancelled with a full return)', 'service_role', NULL, pg_temp.new_order('08204','live',3000,0,'TX'), 'live');
UPDATE public.bazaar_orders SET status='awaiting_fulfillment_approval', paid_at=now() WHERE id='00000000-0000-0000-0000-000000008204';
SELECT public.t('a paid real order with no tax is counted in its own state', 'authenticated', :'OWNER', $$SELECT sales_cents || '/' || transactions || '/' || tax_collected_cents FROM public.owner_tax_nexus_progress() WHERE code='TX'$$, '3000/1/0');
UPDATE public.bazaar_orders SET status='canceled' WHERE id='00000000-0000-0000-0000-000000008204';
SELECT public.t('a cancelled (fully returned) real order is no longer counted', 'authenticated', :'OWNER', $$SELECT sales_cents || '/' || transactions FROM public.owner_tax_nexus_progress() WHERE code='TX'$$, '0/0');
SELECT public.t('every one of the 56 places is still listed once', 'authenticated', :'OWNER', $$SELECT count(*) || '/' || count(DISTINCT code) FROM public.owner_tax_nexus_progress()$$, '56/56');

-- ---- The Owner closes real payments again ----
SELECT public.t('(a second real order is waiting for payment)', 'service_role', NULL, pg_temp.new_order('08205','live',2500,200,'NY'), 'live');
SELECT pg_temp.add_line('08205', '120', 1, 2500);
SELECT public.t('(its stock is held)', 'service_role', NULL, $$SELECT public.bazaar_reserve_order_inventory('00000000-0000-0000-0000-000000008205', date_trunc('second', now()) + interval '31 minutes')::text$$, 'true');
SELECT public.t('the Owner closes real payments', 'authenticated', :'OWNER', $$SELECT public.owner_set_bazaar_live_payments(false, 'Rehearsal: closing real payments again')::text$$, 'false');
SELECT public.t('no new real order can be created once closed', 'service_role', NULL, pg_temp.new_order('08206','live',2500,200,'NY'), 'ERROR: BAZAAR_LIVE_NOT_RELEASED%');
SELECT public.t('a payment already on its way is still accepted after closing', 'service_role', NULL, $$SELECT public.bazaar_settle_order('00000000-0000-0000-0000-000000008205', 2700, 'usd', 'cs_08205', 'pi_08205')$$, 'awaiting_fulfillment_approval');
SELECT public.t('test orders keep working while real payments are closed', 'service_role', NULL, pg_temp.new_order('08207','sandbox',2500,200,'NY'), 'sandbox');
SELECT public.c('both switch changes are in the history', 'SELECT count(*) FROM public.bazaar_payment_release_history', '2');
SELECT public.t('the history cannot be edited, even by the server', 'service_role', NULL, $$UPDATE public.bazaar_payment_release_history SET note='rewritten history' RETURNING note$$, 'ERROR:%');
SELECT public.c('the history cannot be removed by the database owner either', $$DELETE FROM public.bazaar_payment_release_history RETURNING id::text$$, 'ERROR: PB Bazaar payment release history cannot be changed or removed');
