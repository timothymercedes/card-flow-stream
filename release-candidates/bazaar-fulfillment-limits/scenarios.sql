-- Runs after the original 195-check scenarios on invented local fixtures only.
\set OWNER '00000000-0000-0000-0000-00000000000a'
\set BUYER '00000000-0000-0000-0000-000000000006'
\set CJ '00000000-0000-0000-0000-000000000201'
SELECT public.c('limits patch: replaced steps match the live bodies before replacement', $$SELECT string_agg(proname||' '||md5(prosrc), E'\n' order by proname) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('bazaar_auto_reserve_payment','owner_bazaar_fulfillment','owner_set_bazaar_fulfillment')$$,
'bazaar_auto_reserve_payment 19c5041dfaf8c942b0f0459b46087de4
owner_bazaar_fulfillment fdac96045bea7c7b29e0ee17a3bb03fa
owner_set_bazaar_fulfillment 969f9eae46f3fd57de57dd3ced6dc26a');
\i ../bazaar-fulfillment-limits/schema.sql
SELECT public.c('two added settings start without changing any decision or switching anything on', $$SELECT max_cost_increase_cents::text || '/' || min_profit_bps FROM public.bazaar_fulfillment_control$$, '100000/0');
SELECT public.t('members cannot change the six rules', 'authenticated', :'BUYER', $$SELECT public.owner_set_bazaar_fulfillment_limits(false,15000,200000,500,200,100,1000,'Member trying to set limits')::text$$, 'ERROR: Only the Owner can change PB Bazaar fulfillment');
SELECT public.t('visitors cannot change the six rules', 'anon', NULL, $$SELECT public.owner_set_bazaar_fulfillment_limits(false,15000,200000,500,200,100,1000,'Visitor trying to set limits')::text$$, 'ERROR: permission denied%');
DELETE FROM public.rehearsal_unlocked WHERE user_id = :'OWNER';
SELECT public.t('the six-rule change needs the Owner staff code', 'authenticated', :'OWNER', $$SELECT public.owner_set_bazaar_fulfillment_limits(false,15000,200000,500,200,100,1000,'Owner without staff code')::text$$, 'ERROR: Enter your staff authorization code to continue');
INSERT INTO public.rehearsal_unlocked VALUES (:'OWNER');
SELECT public.t('a short note refuses the settings', 'authenticated', :'OWNER', $$SELECT public.owner_set_bazaar_fulfillment_limits(false,15000,200000,500,200,100,1000,'short')::text$$, 'ERROR: Write a note of at least 10 characters');
SELECT public.t('negative cap refuses the settings', 'authenticated', :'OWNER', $$SELECT public.owner_set_bazaar_fulfillment_limits(false,15000,200000,500,-1,100,1000,'Negative cap test fixture')::text$$, 'ERROR: new row for relation "bazaar_fulfillment_control" violates check constraint%');
SELECT public.t('invalid percentage refuses the settings', 'authenticated', :'OWNER', $$SELECT public.owner_set_bazaar_fulfillment_limits(false,15000,200000,500,200,100,10000,'Bad percentage test fixture')::text$$, 'ERROR: new row for relation "bazaar_fulfillment_control" violates check constraint%');
SELECT public.t('the Owner can save all six rules without switching buying on', 'authenticated', :'OWNER', $$SELECT public.owner_set_bazaar_fulfillment_limits(false,15000,200000,500,200,100,1000,'Owner-approved initial rules')::text$$, 'false');
SELECT public.t('dashboard shows all six exact limits', 'authenticated', :'OWNER', $$SELECT (r->'control'->>'per_order_limit_cents')||'/'||(r->'control'->>'daily_limit_cents')||'/'||(r->'control'->>'max_cost_increase_bps')||'/'||(r->'control'->>'max_cost_increase_cents')||'/'||(r->'control'->>'min_profit_cents')||'/'||(r->'control'->>'min_profit_bps') FROM public.owner_bazaar_fulfillment() r$$, '15000/200000/500/200/100/1000');
SELECT public.c('a permanent history snapshot keeps all six limits', $$SELECT snapshot->>'max_cost_increase_cents'||'/'||(snapshot->>'min_profit_bps') FROM public.bazaar_fulfillment_control_history ORDER BY id DESC LIMIT 1$$,'200/1000');
SELECT public.t('a blank setting keeps its value', 'authenticated', :'OWNER', $$SELECT public.owner_set_bazaar_fulfillment_limits(false,NULL,NULL,NULL,NULL,NULL,NULL,'Keep existing spending limits')::text$$,'false');
-- Throwaway original function reversal must restore live bodies and keep all records and settings.
CREATE TEMP TABLE before_undo AS SELECT md5(string_agg(s::text, ',' ORDER BY s.id)) fp FROM public.bazaar_supplier_orders s;
\i ../bazaar-fulfillment-limits/rollback.sql
SELECT public.c('reversal restores the two live bodies exactly', $$SELECT string_agg(proname||' '||md5(prosrc), E'\n' order by proname) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('bazaar_auto_reserve_payment','owner_bazaar_fulfillment','owner_set_bazaar_fulfillment')$$,
'bazaar_auto_reserve_payment 19c5041dfaf8c942b0f0459b46087de4
owner_bazaar_fulfillment fdac96045bea7c7b29e0ee17a3bb03fa
owner_set_bazaar_fulfillment 969f9eae46f3fd57de57dd3ced6dc26a');
SELECT public.c('reversal keeps supplier orders exactly', $$SELECT (SELECT fp FROM before_undo) = (SELECT md5(string_agg(s::text, ',' ORDER BY s.id)) FROM public.bazaar_supplier_orders s)$$,'true');
SELECT public.c('reversal keeps the two settings and their values', $$SELECT max_cost_increase_cents::text || '/' || min_profit_bps FROM public.bazaar_fulfillment_control$$,'200/1000');
\i ../bazaar-fulfillment-limits/schema.sql
\i ../bazaar-fulfillment-limits/owner-limits.sql
SELECT public.c('initial data update switches nothing on', $$SELECT auto_enabled::text || '/' || paused FROM public.bazaar_fulfillment_control$$,'false/false');
-- Re-enable only in this local copy for financial boundary tests.
SELECT set_config('request.jwt.claims', json_build_object('role','authenticated','sub',:'OWNER')::text, false);
SELECT public.bazaar_record_supplier_capability(:'CJ', true, true, 500000, 'Invented local supplier sufficient balance');
SELECT public.owner_set_bazaar_supplier_automation(:'CJ',true,true,'Local rehearsal supplier switches');
SELECT public.owner_set_bazaar_fulfillment_limits(true,15000,200000,500,200,100,1000,'Local rehearsal six limit checks');
UPDATE public.bazaar_supplier_payments SET reserved_at = now() - interval '25 hours' WHERE supplier_order_id IS NOT NULL;
-- New paid orders at precise boundaries. All have one supplier and no manual approval.
CREATE FUNCTION public.limit_order(_n text, _cost integer, _profit integer, _revenue integer) RETURNS uuid LANGUAGE plpgsql AS $$
BEGIN
  PERFORM public.rehearsal_order(_n,'live',ARRAY['00000000-0000-0000-0000-000000000201']::uuid[],_cost,_profit,_revenue-500);
  PERFORM public.bazaar_auto_claim(public.ord(_n));
  PERFORM public.bazaar_auto_placed(public.so(_n),'CJ-LIMIT-'||_n,'SD-LIMIT-'||_n);
  -- Trusted cost proof, independent of the legacy expected-profit estimate.
  UPDATE public.bazaar_supplier_orders SET actual_payment_fee_cents=0, other_cost_cents=_revenue-_cost-_profit WHERE id=public.so(_n);
  RETURN public.so(_n);
END $$;
SELECT public.limit_order('61',14000,4000,20000);
SELECT public.t('$150 per order allowed exactly', 'service_role',NULL,$$SELECT public.bazaar_auto_reserve_payment(public.so('61'),15000,'P61')$$,'price_increase');
-- 61 deliberately fails on increase, now make cost exactly charge to isolate order limit.
UPDATE public.bazaar_supplier_orders SET quoted_cost_cents=15000, held_reason=NULL WHERE id=public.so('61');
SELECT public.t('exact $150 charge allowed when other rules pass', 'service_role',NULL,$$SELECT public.bazaar_auto_reserve_payment(public.so('61'),15000,'P61')$$,'reserved');
SELECT public.limit_order('62',15001,5000,25000);
SELECT public.t('one cent over $150 refused', 'service_role',NULL,$$SELECT public.bazaar_auto_reserve_payment(public.so('62'),15001,'P62')$$,'over_order_limit');
SELECT public.limit_order('63',1000,500,3000);
SELECT public.t('5% increase allowed exactly ($10 to $10.50)', 'service_role',NULL,$$SELECT public.bazaar_auto_reserve_payment(public.so('63'),1050,'P63')$$,'reserved');
SELECT public.limit_order('64',1000,500,3000);
SELECT public.t('one cent over 5% refused', 'service_role',NULL,$$SELECT public.bazaar_auto_reserve_payment(public.so('64'),1051,'P64')$$,'price_increase');
SELECT public.limit_order('65',10000,3000,15000);
SELECT public.t('$2 increase allowed exactly even when less than 5%', 'service_role',NULL,$$SELECT public.bazaar_auto_reserve_payment(public.so('65'),10200,'P65')$$,'reserved');
SELECT public.limit_order('66',10000,3000,15000);
SELECT public.t('one cent over $2 refused even though below 5%', 'service_role',NULL,$$SELECT public.bazaar_auto_reserve_payment(public.so('66'),10201,'P66')$$,'price_increase');
SELECT public.limit_order('67',800,100,1000);
SELECT public.t('exact $1 and exact 10% allowed together', 'service_role',NULL,$$SELECT public.bazaar_auto_reserve_payment(public.so('67'),800,'P67')$$,'reserved');
SELECT public.limit_order('68',800,99,900);
SELECT public.t('more than 10% but below $1 refused', 'service_role',NULL,$$SELECT public.bazaar_auto_reserve_payment(public.so('68'),800,'P68')$$,'unprofitable');
SELECT public.limit_order('69',800,199,2000);
SELECT public.t('more than $1 but below 10% refused', 'service_role',NULL,$$SELECT public.bazaar_auto_reserve_payment(public.so('69'),800,'P69')$$,'unprofitable');
SELECT public.limit_order('70',800,200,2000);
UPDATE public.bazaar_orders SET tax_cents=10000,total_cents=subtotal_cents+shipping_cents+10000 WHERE id=public.ord('70');
SELECT public.t('sales tax never enters the profit margin denominator', 'service_role',NULL,$$SELECT public.bazaar_auto_reserve_payment(public.so('70'),800,'P70')$$,'reserved');
SELECT public.limit_order('71',10000,3000,15000);
UPDATE public.bazaar_supplier_payments SET reserved_at=now()-interval '25 hours' WHERE supplier_order_id IS NOT NULL;
-- Place $1,900 in the last 24 hours without changing any amount: use $10,000+ $800 actual prior reservations.
UPDATE public.bazaar_fulfillment_control SET daily_limit_cents=200000 WHERE id=true;
SELECT public.t('rolling budget allows the remaining amount exactly', 'service_role',NULL,$$SELECT public.bazaar_auto_reserve_payment(public.so('71'),10000,'P71')$$,'reserved');
UPDATE public.bazaar_supplier_payments SET amount_cents=200000 WHERE supplier_order_id=public.so('71');
SELECT public.limit_order('72',800,200,2000);
SELECT public.t('next payment cannot exceed the rolling budget', 'service_role',NULL,$$SELECT public.bazaar_auto_reserve_payment(public.so('72'),800,'P72')$$,'over_daily_limit');
UPDATE public.bazaar_supplier_payments SET reserved_at=now()-interval '25 hours' WHERE supplier_order_id=public.so('71');
SELECT public.t('payment outside the rolling 24 hours frees budget without manual approval', 'service_role',NULL,$$SELECT public.bazaar_auto_reserve_payment(public.so('72'),800,'P72')$$,'reserved');
SELECT public.t('repeating a reservation never buys or pays twice', 'service_role',NULL,$$SELECT public.bazaar_auto_reserve_payment(public.so('72'),800,'P72')$$,'already_reserved');

SELECT public.limit_order('73',800,200,2000);
UPDATE public.bazaar_supplier_orders SET actual_payment_fee_cents=NULL WHERE id=public.so('73');
SELECT public.t('unconfirmed fees refuse payment instead of estimating net profit', 'service_role',NULL,$$SELECT public.bazaar_auto_reserve_payment(public.so('73'),800,'P73')$$,'costs_unverified');
SELECT public.t('browsers cannot forge a confirmed payment fee', 'authenticated', :'OWNER', $$SELECT public.bazaar_auto_confirm_costs(public.so('73'),'pi_fake',0)::text$$,'ERROR: permission denied%');
SELECT public.t('a mismatched payment cannot confirm fees', 'service_role',NULL,$$SELECT public.bazaar_auto_confirm_costs(public.so('73'),'pi_fake',0)::text$$,'false');
UPDATE public.bazaar_order_private_details SET stripe_payment_intent_id='pi_73', validation_snapshot='{"automation_costs":{"other_cost_cents":1000}}' WHERE order_id=public.ord('73');
SELECT public.t('trusted proof binds fees to the paid order and snapshots other costs', 'service_role',NULL,$$SELECT public.bazaar_auto_confirm_costs(public.so('73'),'pi_73',50)::text$$,'true');
UPDATE public.bazaar_supplier_orders SET held_reason=NULL WHERE id=public.so('73');
SELECT public.t('actual card fee can bring net margin below 10%', 'service_role',NULL,$$SELECT public.bazaar_auto_reserve_payment(public.so('73'),800,'P73')$$,'unprofitable');
SELECT public.t('six-rule settings step also works with every value left unchanged', 'authenticated', :'OWNER', $$SELECT public.owner_set_bazaar_fulfillment_limits(false,NULL,NULL,NULL,NULL,NULL,NULL,'Finish limit checks without spending')::text$$,'false');
-- Bring the original tests' amounts back for their final switch-off dashboard assertion.
DELETE FROM public.bazaar_supplier_payments WHERE supplier_order_id IN (SELECT public.so(n::text) FROM generate_series(61,72) n);
