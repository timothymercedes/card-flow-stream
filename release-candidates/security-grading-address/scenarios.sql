\set ON_ERROR_STOP 1
\set alice '''00000000-0000-0000-0000-00000000000a'''
\set bob '''00000000-0000-0000-0000-00000000000b'''
CREATE TABLE public.t_results(n serial, name text, ok boolean); GRANT ALL ON public.t_results, public.t_results_n_seq TO anon, authenticated, service_role;
-- Runs one statement as a role and member, and records whether the outcome matches.
CREATE FUNCTION public.t(_name text, _role text, _uid text, _sql text, _expect text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE got text;
BEGIN
  PERFORM set_config('test.uid', coalesce(_uid,''), true);
  EXECUTE format('SET LOCAL ROLE %I', _role);
  BEGIN EXECUTE _sql INTO got; got := coalesce(got, 'null'); EXCEPTION WHEN OTHERS THEN got := 'ERROR: ' || SQLERRM; END;
  RESET ROLE;
  INSERT INTO public.t_results(name, ok) VALUES (_name || ' -> ' || left(got, 90), got LIKE _expect);
END $$;
-- people: a=alice b=bob (members), 5=seller, 6=buyer, 7=other member, 9=admin
INSERT INTO public.user_roles VALUES ('00000000-0000-0000-0000-000000000009','admin');
INSERT INTO public.vault_cards VALUES ('00000000-0000-0000-0000-0000000000c1', :alice), ('00000000-0000-0000-0000-0000000000c2', :bob), ('00000000-0000-0000-0000-0000000000c3', :alice);

-- ===== graded certificates =====
SELECT public.t('member writes a certificate row directly', 'authenticated', :alice, $q$INSERT INTO public.graded_cards(vault_card_id,user_id,grader,cert_number) VALUES ('00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-00000000000a','psa','11111111') RETURNING 'inserted'$q$, 'ERROR: permission denied%');
SELECT public.t('server registers the certificate for Alice', 'service_role', NULL, $q$INSERT INTO public.graded_cards(vault_card_id,user_id,grader,cert_number,grade) VALUES ('00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-00000000000a','psa','11111111','9') RETURNING 'inserted'$q$, 'inserted');
SELECT public.t('server registers the same certificate for Bob', 'service_role', NULL, $q$INSERT INTO public.graded_cards(vault_card_id,user_id,grader,cert_number) VALUES ('00000000-0000-0000-0000-0000000000c2','00000000-0000-0000-0000-00000000000b','psa','11111111') RETURNING 'inserted'$q$, 'ERROR: duplicate key%');
SELECT public.t('server tries to hand the certificate to Bob', 'service_role', NULL, $q$WITH x AS (UPDATE public.graded_cards SET user_id='00000000-0000-0000-0000-00000000000b', vault_card_id='00000000-0000-0000-0000-0000000000c2' WHERE cert_number='11111111' RETURNING 1) SELECT count(*)::text FROM x$q$, 'ERROR: A registered certificate cannot be reassigned');
SELECT public.t('server tries to change the certificate number', 'service_role', NULL, $q$WITH x AS (UPDATE public.graded_cards SET cert_number='22222222' WHERE cert_number='11111111' RETURNING 1) SELECT count(*)::text FROM x$q$, 'ERROR: A registered certificate cannot be reassigned');
SELECT public.t('database owner tries to hand the certificate to Bob', 'postgres', NULL, $q$WITH x AS (UPDATE public.graded_cards SET user_id='00000000-0000-0000-0000-00000000000b' WHERE cert_number='11111111' RETURNING 1) SELECT count(*)::text FROM x$q$, 'ERROR: A registered certificate cannot be reassigned');
SELECT public.t('server attaches a certificate to someone else''s card', 'service_role', NULL, $q$INSERT INTO public.graded_cards(vault_card_id,user_id,grader,cert_number) VALUES ('00000000-0000-0000-0000-0000000000c2','00000000-0000-0000-0000-00000000000a','psa','33333333') RETURNING 'inserted'$q$, 'ERROR: A certificate can only be attached to its owner''s own card');
SELECT public.t('Alice edits her certificate row directly', 'authenticated', :alice, $q$WITH x AS (UPDATE public.graded_cards SET grade='10' WHERE cert_number='11111111' RETURNING 1) SELECT count(*)::text FROM x$q$, 'ERROR: permission denied%');
SELECT public.t('server refreshes Alice''s grade and moves it to her other card', 'service_role', NULL, $q$WITH x AS (UPDATE public.graded_cards SET grade='10', vault_card_id='00000000-0000-0000-0000-0000000000c3' WHERE cert_number='11111111' AND user_id='00000000-0000-0000-0000-00000000000a' RETURNING 1) SELECT count(*)::text FROM x$q$, '1');
SELECT public.t('certificate still belongs to Alice', 'postgres', NULL, $q$SELECT user_id::text || ' grade ' || grade FROM public.graded_cards WHERE cert_number='11111111'$q$, '00000000-0000-0000-0000-00000000000a grade 10');
SELECT public.t('Alice still sees her certificate', 'authenticated', :alice, $q$SELECT count(*)::text FROM public.graded_cards$q$, '1');
SELECT public.t('Bob cannot see Alice''s certificate', 'authenticated', :bob, $q$SELECT count(*)::text FROM public.graded_cards$q$, '0');
SELECT public.t('signed-out visitor cannot read certificates', 'anon', NULL, $q$SELECT count(*)::text FROM public.graded_cards$q$, 'ERROR: permission denied%');
SELECT public.t('Bob cannot remove Alice''s certificate', 'authenticated', :bob, $q$WITH x AS (DELETE FROM public.graded_cards WHERE cert_number='11111111' RETURNING 1) SELECT count(*)::text FROM x$q$, '0');
SELECT public.t('Alice can still remove her own certificate', 'authenticated', :alice, $q$WITH x AS (DELETE FROM public.graded_cards WHERE cert_number='11111111' RETURNING 1) SELECT count(*)::text FROM x$q$, '1');

-- ===== order addresses =====
INSERT INTO public.orders(id,buyer_id,seller_id,status,payment_status,ship_name,ship_address,ship_city,ship_state,ship_zip,ship_country) VALUES
 ('00000000-0000-0000-0000-0000000000d1','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000005','pending','paid','Pat Buyer','1 Main St','Albany','NY','12207','US'),
 ('00000000-0000-0000-0000-0000000000d2','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000005','pending','paid','Pat Buyer','1 Main St','Albany','NY','12207','US'),
 ('00000000-0000-0000-0000-0000000000d3','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000005','shipped','paid','Pat Buyer','1 Main St','Albany','NY','12207','US'),
 ('00000000-0000-0000-0000-0000000000d4','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000005','pending','awaiting_payment','Pat Buyer','1 Main St','Albany','NY','12207','US');
SELECT public.t('seller reads the address of a paid order to ship it', 'authenticated', '00000000-0000-0000-0000-000000000005', $q$SELECT ship_name||', '||ship_address||', '||ship_city||' '||ship_zip FROM public.orders WHERE id='00000000-0000-0000-0000-0000000000d1'$q$, 'Pat Buyer, 1 Main St, Albany 12207');
SELECT public.t('seller adds tracking; address stays', 'authenticated', '00000000-0000-0000-0000-000000000005', $q$WITH x AS (UPDATE public.orders SET tracking_number='9400', status='shipped' WHERE id='00000000-0000-0000-0000-0000000000d1' RETURNING ship_address) SELECT ship_address FROM x$q$, '1 Main St');
SELECT public.t('seller still cannot edit the address', 'authenticated', '00000000-0000-0000-0000-000000000005', $q$WITH x AS (UPDATE public.orders SET ship_address='elsewhere' WHERE id='00000000-0000-0000-0000-0000000000d1' RETURNING 1) SELECT count(*)::text FROM x$q$, 'ERROR: Sellers cannot modify the shipping address');
SELECT public.t('server cancels a paid order', 'service_role', NULL, $q$WITH x AS (UPDATE public.orders SET status='cancelled' WHERE id='00000000-0000-0000-0000-0000000000d1' RETURNING 1) SELECT count(*)::text FROM x$q$, '1');
SELECT public.t('seller reads the cancelled order: street address gone, state and country kept', 'authenticated', '00000000-0000-0000-0000-000000000005', $q$SELECT coalesce(ship_name,'-')||coalesce(ship_address,'-')||coalesce(ship_city,'-')||coalesce(ship_zip,'-')||' '||ship_state||' '||ship_country FROM public.orders WHERE id='00000000-0000-0000-0000-0000000000d1'$q$, '---- NY US');
SELECT public.t('seller cancels their own order; the existing address guard does not object', 'authenticated', '00000000-0000-0000-0000-000000000005', $q$WITH x AS (UPDATE public.orders SET status='cancelled' WHERE id='00000000-0000-0000-0000-0000000000d2' RETURNING coalesce(ship_address,'hidden')) SELECT * FROM x$q$, 'hidden');
SELECT public.t('server marks a shipped order refunded', 'service_role', NULL, $q$WITH x AS (UPDATE public.orders SET payment_status='refunded' WHERE id='00000000-0000-0000-0000-0000000000d3' RETURNING coalesce(ship_address,'hidden')) SELECT * FROM x$q$, 'hidden');
SELECT public.t('seller cannot read the archived addresses', 'authenticated', '00000000-0000-0000-0000-000000000005', $q$SELECT count(*)::text FROM public.order_address_archive$q$, '0');
SELECT public.t('another member cannot read the archived addresses', 'authenticated', '00000000-0000-0000-0000-000000000007', $q$SELECT count(*)::text FROM public.order_address_archive$q$, '0');
SELECT public.t('signed-out visitor cannot read the archived addresses', 'anon', NULL, $q$SELECT count(*)::text FROM public.order_address_archive$q$, 'ERROR: permission denied%');
SELECT public.t('the buyer still reads their own address', 'authenticated', '00000000-0000-0000-0000-000000000006', $q$SELECT count(*)::text||' '||min(ship_address) FROM public.order_address_archive$q$, '3 1 Main St');
SELECT public.t('an admin reads the address for disputes and records', 'authenticated', '00000000-0000-0000-0000-000000000009', $q$SELECT ship_name||', '||ship_address||', '||ship_city||' '||ship_zip||' ('||reason||')' FROM public.order_address_archive WHERE order_id='00000000-0000-0000-0000-0000000000d3'$q$, 'Pat Buyer, 1 Main St, Albany 12207 (refunded)');
SELECT public.t('a member cannot write to the archive', 'authenticated', '00000000-0000-0000-0000-000000000006', $q$WITH x AS (UPDATE public.order_address_archive SET ship_address='x' RETURNING 1) SELECT count(*)::text FROM x$q$, 'ERROR: permission denied%');
SELECT public.t('an address written back onto a cancelled order is removed again', 'service_role', NULL, $q$WITH x AS (UPDATE public.orders SET ship_address='9 New Rd' WHERE id='00000000-0000-0000-0000-0000000000d1' RETURNING coalesce(ship_address,'hidden')) SELECT * FROM x$q$, 'hidden');
SELECT public.t('the archive keeps the name alongside the newer street', 'postgres', NULL, $q$SELECT ship_name||', '||ship_address FROM public.order_address_archive WHERE order_id='00000000-0000-0000-0000-0000000000d1'$q$, 'Pat Buyer, 9 New Rd');
SELECT public.t('an unpaid order keeps its address for checkout', 'authenticated', '00000000-0000-0000-0000-000000000006', $q$SELECT ship_address FROM public.orders WHERE id='00000000-0000-0000-0000-0000000000d4'$q$, '1 Main St');
