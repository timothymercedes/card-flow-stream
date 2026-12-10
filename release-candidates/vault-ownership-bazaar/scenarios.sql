-- Invented accounts, catalog and orders only; the shared database is never used.
CREATE FUNCTION public.c(_name text, _sql text, _expect text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE got text;
BEGIN
  BEGIN EXECUTE _sql INTO got; got := coalesce(got, 'null'); EXCEPTION WHEN OTHERS THEN got := 'ERROR: ' || SQLERRM; END;
  INSERT INTO public.t_results(name, ok) VALUES (_name || ' -> ' || left(got, 150), got LIKE _expect);
END $f$;

SET session_replication_role = replica;
INSERT INTO public.bazaar_stores(id,slug,name,owner_id,status) VALUES
 ('00000000-0000-0000-0000-000000000100','pb-bazaar-direct','PB Bazaar Direct','00000000-0000-0000-0000-000000000005','active');
INSERT INTO public.bazaar_products(id,store_id,title,department,condition,status) VALUES
 ('00000000-0000-0000-0000-000000000110','00000000-0000-0000-0000-000000000100','Desk Lamp','home','new','published'),
 ('00000000-0000-0000-0000-000000000111','00000000-0000-0000-0000-000000000100','Deck Box','tcg','new','published');
INSERT INTO public.bazaar_product_variants(id,product_id,sku,price_cents,quantity) VALUES
 ('00000000-0000-0000-0000-000000000120','00000000-0000-0000-0000-000000000110','LAMP-BLUE',2500,20),
 ('00000000-0000-0000-0000-000000000121','00000000-0000-0000-0000-000000000111','DECK-RED',500,20),
 ('00000000-0000-0000-0000-000000000122','00000000-0000-0000-0000-000000000110','LAMP-GREEN',1000,20),
 ('00000000-0000-0000-0000-000000000123','00000000-0000-0000-0000-000000000110','LAMP-WHITE',700,20),
 ('00000000-0000-0000-0000-000000000124','00000000-0000-0000-0000-000000000110','LAMP-BLACK',800,20);

INSERT INTO public.bazaar_orders(id,order_number,buyer_id,store_id,source,status,environment,currency,subtotal_cents,total_cents,tax_calculation_status,tax_provider,tax_jurisdiction) VALUES
 ('00000000-0000-0000-0000-000000008001','BZ-TEST-001','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000100','cart','pending_payment','sandbox','usd',5500,5500,'complete','stripe_tax','US-NY'),
 ('00000000-0000-0000-0000-000000008002','BZ-TEST-002','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000100','buy_now','pending_payment','sandbox','usd',1000,1000,'complete','stripe_tax','US-NY'),
 ('00000000-0000-0000-0000-000000008003','BZ-TEST-003','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000100','buy_now','pending_payment','sandbox','usd',700,700,'complete','stripe_tax','US-NY'),
 ('00000000-0000-0000-0000-000000008004','BZ-TEST-004','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000100','buy_now','pending_payment','sandbox','usd',1000,1000,'complete','stripe_tax','US-NY'),
 ('00000000-0000-0000-0000-000000008005','BZ-TEST-005','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000100','buy_now','pending_payment','sandbox','usd',800,800,'complete','stripe_tax','US-NY'),
 ('00000000-0000-0000-0000-000000008006','BZ-TEST-006','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000100','buy_now','pending_payment','sandbox','usd',1000,1000,'complete','stripe_tax','US-NY'),
 ('00000000-0000-0000-0000-000000008007','BZ-TEST-007','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000100','buy_now','pending_payment','sandbox','usd',1000,1000,'complete','stripe_tax','US-NY');
INSERT INTO public.bazaar_order_items(id,order_id,product_id,variant_id,title,variant_label,image_url,quantity,unit_price_cents,line_total_cents) VALUES
 ('00000000-0000-0000-0000-000000000201','00000000-0000-0000-0000-000000008001','00000000-0000-0000-0000-000000000110','00000000-0000-0000-0000-000000000120','Desk Lamp','Blue','https://img.example/lamp.png',2,2500,5000),
 ('00000000-0000-0000-0000-000000000202','00000000-0000-0000-0000-000000008001','00000000-0000-0000-0000-000000000111','00000000-0000-0000-0000-000000000121','Deck Box','Red','https://img.example/deck.png',1,500,500),
 ('00000000-0000-0000-0000-000000000203','00000000-0000-0000-0000-000000008002','00000000-0000-0000-0000-000000000110','00000000-0000-0000-0000-000000000122','Desk Lamp','Green','https://img.example/green.png',1,1000,1000),
 ('00000000-0000-0000-0000-000000000204','00000000-0000-0000-0000-000000008003','00000000-0000-0000-0000-000000000110','00000000-0000-0000-0000-000000000123','Desk Lamp','White','https://img.example/white.png',1,700,700),
 ('00000000-0000-0000-0000-000000000205','00000000-0000-0000-0000-000000008004','00000000-0000-0000-0000-000000000110','00000000-0000-0000-0000-000000000122','FAULT','Green','https://img.example/green.png',1,1000,1000),
 ('00000000-0000-0000-0000-000000000206','00000000-0000-0000-0000-000000008005','00000000-0000-0000-0000-000000000110','00000000-0000-0000-0000-000000000124','Desk Lamp','Black','https://img.example/black.png',1,800,800),
 ('00000000-0000-0000-0000-000000000207','00000000-0000-0000-0000-000000008006','00000000-0000-0000-0000-000000000110','00000000-0000-0000-0000-000000000122','Desk Lamp','Green','https://img.example/green.png',1,1000,1000),
 ('00000000-0000-0000-0000-000000000208','00000000-0000-0000-0000-000000008007','00000000-0000-0000-0000-000000000110','00000000-0000-0000-0000-000000000122','Desk Lamp','Green','https://img.example/green.png',1,1000,1000);
INSERT INTO public.bazaar_order_private_details(order_id,stripe_checkout_session_id,idempotency_key) VALUES
 ('00000000-0000-0000-0000-000000008001','cs_test_001','idem_test_001');
INSERT INTO public.bazaar_inventory_reservations(order_id,variant_id,quantity,expires_at,status) VALUES
 ('00000000-0000-0000-0000-000000008001','00000000-0000-0000-0000-000000000120',2,now()+interval '20 minutes','active'),
 ('00000000-0000-0000-0000-000000008001','00000000-0000-0000-0000-000000000121',1,now()+interval '20 minutes','active');
RESET session_replication_role;

SELECT public.c('unpaid Bazaar orders create no Vault ownership', 'SELECT count(*) FROM public.vault_acquisitions', '0');
SELECT public.t('visitors cannot call the acquisition helper', 'anon', NULL, 'SELECT public._bazaar_vault_acquire(''00000000-0000-0000-0000-000000008001'')', 'ERROR: permission denied%');
SELECT public.t('members cannot call the repair entry point', 'authenticated', '00000000-0000-0000-0000-000000000006', 'SELECT public.bazaar_vault_ownership_repair(''00000000-0000-0000-0000-000000008001'')', 'ERROR: permission denied%');
SELECT public.t('the real signed-settlement function accepts the exact paid total', 'service_role', NULL, 'SELECT public.bazaar_settle_order(''00000000-0000-0000-0000-000000008001'',5500,''usd'',''cs_test_001'',''pi_test_001'')', 'awaiting_fulfillment_approval');
SELECT public.c('real settlement creates all three units across two order lines', 'SELECT count(*) FROM public.vault_acquisitions WHERE order_id=''00000000-0000-0000-0000-000000008001''', '3');
SELECT public.c('all new items belong to the buyer and remain private while awaiting delivery', 'SELECT count(*) FROM public.vault_cards v JOIN public.vault_acquisitions a ON a.card_id=v.id WHERE a.order_id=''00000000-0000-0000-0000-000000008001'' AND v.user_id=''00000000-0000-0000-0000-000000000006'' AND v.visibility=''private'' AND a.state=''awaiting_delivery''', '3');
SELECT public.c('variant names, categories, images and exact unit prices are preserved', 'SELECT count(*) FROM public.vault_cards v JOIN public.vault_acquisitions a ON a.card_id=v.id WHERE a.order_id=''00000000-0000-0000-0000-000000008001'' AND ((v.name=''Desk Lamp — Blue'' AND v.category=''home'' AND v.image_url=''https://img.example/lamp.png'' AND v.purchase_price=25) OR (v.name=''Deck Box — Red'' AND v.category=''tcg'' AND v.image_url=''https://img.example/deck.png'' AND v.purchase_price=5))', '3');
SELECT public.c('acquisition history names the store order and seller without exposing the buyer publicly', 'SELECT count(*) FROM public.vault_cards v JOIN public.vault_acquisitions a ON a.card_id=v.id WHERE a.order_id=''00000000-0000-0000-0000-000000008001'' AND a.seller_id=''00000000-0000-0000-0000-000000000005'' AND v.purchased_from=''PB Bazaar order BZ-TEST-001''', '3');
SELECT public.t('a repeated settlement creates no duplicates', 'service_role', NULL, 'SELECT public.bazaar_settle_order(''00000000-0000-0000-0000-000000008001'',5500,''usd'',''cs_test_001'',''pi_test_001'')', 'awaiting_fulfillment_approval');
SELECT public.c('three units remain after the repeated notice', 'SELECT count(*) FROM public.vault_acquisitions WHERE order_id=''00000000-0000-0000-0000-000000008001''', '3');
SELECT public.t('a service repair is also idempotent', 'service_role', NULL, 'SELECT public.bazaar_vault_ownership_repair(''00000000-0000-0000-0000-000000008001'')', '0');
SELECT public.t('a buyer cannot make an incoming item public', 'authenticated', '00000000-0000-0000-0000-000000000006', 'UPDATE public.vault_cards SET visibility=''public'' WHERE id=(SELECT card_id FROM public.vault_acquisitions WHERE order_id=''00000000-0000-0000-0000-000000008001'' AND unit=1) RETURNING visibility', 'private');
SELECT public.t('a buyer cannot list an incoming item', 'authenticated', '00000000-0000-0000-0000-000000000006', 'INSERT INTO public.listings(seller_id,title,price,channel,visibility,vault_card_id) SELECT user_id,name,25,''marketplace'',''public'',id FROM public.vault_cards WHERE id=(SELECT card_id FROM public.vault_acquisitions WHERE order_id=''00000000-0000-0000-0000-000000008001'' AND unit=1) RETURNING id', 'ERROR: This item is on its way%');

UPDATE public.bazaar_orders SET status='delivered' WHERE id='00000000-0000-0000-0000-000000008001';
SELECT public.c('recorded delivery settles every unit exactly once', 'SELECT count(*) FROM public.vault_acquisitions WHERE order_id=''00000000-0000-0000-0000-000000008001'' AND state=''owned'' AND settled_at IS NOT NULL', '3');
SELECT public.c('delivered items follow the existing post-delivery Vault visibility', 'SELECT count(*) FROM public.vault_cards v JOIN public.vault_acquisitions a ON a.card_id=v.id WHERE a.order_id=''00000000-0000-0000-0000-000000008001'' AND v.visibility=''public''', '3');
UPDATE public.bazaar_orders SET status='canceled' WHERE id='00000000-0000-0000-0000-000000008001';
SELECT public.c('cancellation after delivery does not fabricate a return or reverse possession', 'SELECT count(*) FROM public.vault_acquisitions WHERE order_id=''00000000-0000-0000-0000-000000008001'' AND state=''owned''', '3');

UPDATE public.bazaar_orders SET status='awaiting_fulfillment_approval', paid_at=now() WHERE id='00000000-0000-0000-0000-000000008002';
SELECT public.c('a paid order awaiting shipment is included', 'SELECT state::text FROM public.vault_acquisitions WHERE order_id=''00000000-0000-0000-0000-000000008002''', 'awaiting_delivery');
UPDATE public.bazaar_orders SET status='shipped' WHERE id='00000000-0000-0000-0000-000000008002';
SELECT public.c('shipping alone does not pretend receipt', 'SELECT state::text FROM public.vault_acquisitions WHERE order_id=''00000000-0000-0000-0000-000000008002''', 'awaiting_delivery');
UPDATE public.bazaar_orders SET status='delivered' WHERE id='00000000-0000-0000-0000-000000008002';
SELECT public.c('later delivery settles the shipped item', 'SELECT state::text FROM public.vault_acquisitions WHERE order_id=''00000000-0000-0000-0000-000000008002''', 'owned');

UPDATE public.bazaar_orders SET status='awaiting_fulfillment_approval', paid_at=now() WHERE id='00000000-0000-0000-0000-000000008003';
UPDATE public.bazaar_orders SET status='canceled' WHERE id='00000000-0000-0000-0000-000000008003';
SELECT public.c('cancellation before delivery withdraws the item but retains its record', 'SELECT a.state||''/''||v.status||''/''||v.visibility||''/''||v.collection_only FROM public.vault_acquisitions a JOIN public.vault_cards v ON v.id=a.card_id WHERE a.order_id=''00000000-0000-0000-0000-000000008003''', 'reversed/reversed/private/true');
SELECT public.t('a withdrawn item cannot be made public by its buyer', 'authenticated', '00000000-0000-0000-0000-000000000006', 'UPDATE public.vault_cards SET visibility=''public'',status=''available'' WHERE id=(SELECT card_id FROM public.vault_acquisitions WHERE order_id=''00000000-0000-0000-0000-000000008003'') RETURNING status||''/''||visibility', 'reversed/private');

-- Force a Vault-only fault. The order's paid update must still commit; after correction, service repair restores all units.
ALTER TABLE public.vault_cards ADD CONSTRAINT rehearsal_bazaar_fault CHECK (name <> 'FAULT' AND name NOT LIKE 'FAULT —%') NOT VALID;
UPDATE public.bazaar_orders SET status='awaiting_fulfillment_approval', paid_at=now() WHERE id='00000000-0000-0000-0000-000000008004';
SELECT public.c('a Vault fault does not roll back the paid order', 'SELECT status||''/''||(paid_at IS NOT NULL) FROM public.bazaar_orders WHERE id=''00000000-0000-0000-0000-000000008004''', 'awaiting_fulfillment_approval/true');
SELECT public.c('the failed subtransaction leaves no partial acquisition', 'SELECT count(*) FROM public.vault_acquisitions WHERE order_id=''00000000-0000-0000-0000-000000008004''', '0');
ALTER TABLE public.vault_cards DROP CONSTRAINT rehearsal_bazaar_fault;
UPDATE public.bazaar_order_items SET title='Desk Lamp' WHERE order_id='00000000-0000-0000-0000-000000008004';
SELECT public.t('service-only repair recovers the corrected paid order', 'service_role', NULL, 'SELECT public.bazaar_vault_ownership_repair(''00000000-0000-0000-0000-000000008004'')', '1');
SELECT public.c('repair created the complete item at the original paid price', 'SELECT v.name||''/''||a.state FROM public.vault_cards v JOIN public.vault_acquisitions a ON a.card_id=v.id WHERE a.order_id=''00000000-0000-0000-0000-000000008004'' AND v.purchase_price=10', 'Desk Lamp — Green/awaiting_delivery');

UPDATE public.bazaar_orders SET status='delivered', paid_at=now() WHERE id='00000000-0000-0000-0000-000000008006';
SELECT public.c('payment and delivery recorded together create an already-owned item', 'SELECT a.state||''/''||v.visibility FROM public.vault_acquisitions a JOIN public.vault_cards v ON v.id=a.card_id WHERE a.order_id=''00000000-0000-0000-0000-000000008006''', 'owned/public');
UPDATE public.bazaar_orders SET status='payment_failed' WHERE id='00000000-0000-0000-0000-000000008007';
SELECT public.c('a failed unpaid order never creates an item', 'SELECT count(*) FROM public.vault_acquisitions WHERE order_id=''00000000-0000-0000-0000-000000008007''', '0');
SELECT public.t('members still cannot write acquisition history', 'authenticated', '00000000-0000-0000-0000-000000000006', 'INSERT INTO public.vault_acquisitions(order_id,unit,buyer_id,card_id) VALUES(''00000000-0000-0000-0000-000000008007'',1,''00000000-0000-0000-0000-000000000006'',gen_random_uuid()) RETURNING id', 'ERROR: permission denied%');
SELECT public.c('the rehearsal produced the expected complete acquisition count before switch-off', 'SELECT count(*) FROM public.vault_acquisitions', '7');
