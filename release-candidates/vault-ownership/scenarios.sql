-- Invented people, listings and orders only. Runs as the database owner, which is how verified payment settlement runs.
CREATE FUNCTION public.c(_name text, _sql text, _expect text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE got text;
BEGIN
  BEGIN EXECUTE _sql INTO got; got := coalesce(got, 'null'); EXCEPTION WHEN OTHERS THEN got := 'ERROR: ' || SQLERRM; END;
  INSERT INTO public.t_results(name, ok) VALUES (_name || ' -> ' || left(got, 110), got LIKE _expect);
END $f$;
CREATE FUNCTION public.acq(_order text, _unit int DEFAULT 1) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS $f$ SELECT card_id FROM public.vault_acquisitions WHERE order_id = ('00000000-0000-0000-0000-00000000' || _order)::uuid AND unit = _unit $f$;
GRANT EXECUTE ON FUNCTION public.acq(text, int) TO authenticated, anon;
SET session_replication_role = replica;
INSERT INTO public.listings(id, seller_id, title, channel, visibility, is_demo, price, quantity, image_url, category, tcg_set) VALUES
 ('00000000-0000-0000-0000-000000000260','00000000-0000-0000-0000-000000000005','Blue Lamp','marketplace','public',false,10,5,'https://img.example/lamp.png','home',NULL),
 ('00000000-0000-0000-0000-000000000261','00000000-0000-0000-0000-000000000005','Charizard from a Vault','marketplace','public',false,40,1,NULL,NULL,'Base'),
 ('00000000-0000-0000-0000-000000000262','00000000-0000-0000-0000-000000000005','PB Hub booster','pb_store','public',false,5,10,NULL,NULL,NULL);
INSERT INTO public.vault_cards(id, user_id, name, visibility, tcg_set, grading_cert, is_graded, grader, grade, purchase_price, estimated_value, rarity)
 VALUES ('00000000-0000-0000-0000-000000000901','00000000-0000-0000-0000-000000000005','Charizard','public','Base','CERT-1',true,'PSA','9',500,900,'Holo');
UPDATE public.listings SET vault_card_id = '00000000-0000-0000-0000-000000000901' WHERE id = '00000000-0000-0000-0000-000000000261';
INSERT INTO public.orders(id, listing_id, buyer_id, seller_id, title, amount, shipping_amount, ship_name, ship_address, ship_city, ship_zip, status, payment_status, quantity) VALUES
 ('00000000-0000-0000-0000-000000007001','00000000-0000-0000-0000-000000000260','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000005','Blue Lamp',30,0,'n','a','c','z','pending','awaiting_payment',3),
 ('00000000-0000-0000-0000-000000007002','00000000-0000-0000-0000-000000000261','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000005','Charizard from a Vault',40,0,'n','a','c','z','pending','awaiting_payment',1),
 ('00000000-0000-0000-0000-000000007003',NULL,'00000000-0000-0000-0000-000000000008','00000000-0000-0000-0000-000000000005','Live pull',12,0,'n','a','c','z','pending','awaiting_payment',1),
 ('00000000-0000-0000-0000-000000007004','00000000-0000-0000-0000-000000000260','00000000-0000-0000-0000-000000000008','00000000-0000-0000-0000-000000000005','Blue Lamp',10,0,'n','a','c','z','pending','awaiting_payment',1),
 ('00000000-0000-0000-0000-000000007005','00000000-0000-0000-0000-000000000262','00000000-0000-0000-0000-000000000008','00000000-0000-0000-0000-000000000005','PB Hub booster',10,0,'n','a','c','z','pending','awaiting_payment',2),
 ('00000000-0000-0000-0000-000000007006','00000000-0000-0000-0000-000000000260','00000000-0000-0000-0000-000000000007','00000000-0000-0000-0000-000000000005','Blue Lamp',10,0,'n','a','c','z','pending','awaiting_payment',1),
 ('00000000-0000-0000-0000-000000007007','00000000-0000-0000-0000-000000000260','00000000-0000-0000-0000-000000000007','00000000-0000-0000-0000-000000000005','Blue Lamp',10,0,'n','a','c','z','pending','awaiting_payment',1);
-- An accepted, unpaid Vault offer for two of sally's items, held for the buyer exactly as the live acceptance leaves them.
INSERT INTO public.vault_cards(id, user_id, name, visibility, accept_offers, tcg_set) VALUES
 ('00000000-0000-0000-0000-000000000902','00000000-0000-0000-0000-000000000005','Offer item one','public',true,'Jungle'), ('00000000-0000-0000-0000-000000000903','00000000-0000-0000-0000-000000000005','Offer item two','public',true,'Fossil');
INSERT INTO public.vault_offers(id, owner_id, buyer_id, kind, amount_cents, status, turn, expires_at, accepted_at, payment_due_at)
 VALUES ('00000000-0000-0000-0000-000000008001','00000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000006','whole',5000,'accepted','buyer',now() + interval '1 day',now(),now() + interval '30 minutes');
INSERT INTO public.vault_offer_items(offer_id, card_id, card_name) VALUES ('00000000-0000-0000-0000-000000008001','00000000-0000-0000-0000-000000000902','Offer item one'), ('00000000-0000-0000-0000-000000008001','00000000-0000-0000-0000-000000000903','Offer item two');
UPDATE public.vault_cards SET reserved_offer_id = '00000000-0000-0000-0000-000000008001' WHERE id IN ('00000000-0000-0000-0000-000000000902','00000000-0000-0000-0000-000000000903');
SET session_replication_role = origin;

SELECT public.c('V.01 an unpaid order gives the buyer nothing', $q$SELECT count(*)::text FROM public.vault_acquisitions$q$, '0');
UPDATE public.orders SET payment_status = 'paid', paid_at = now() WHERE id = '00000000-0000-0000-0000-000000007001';
SELECT public.c('V.02 paying for 3 units gives the buyer 3 Vault items', $q$SELECT count(*)::text || ':' || string_agg(DISTINCT v.name || '/' || v.visibility || '/' || v.purchase_price::text || '/' || a.state, ',') FROM public.vault_acquisitions a JOIN public.vault_cards v ON v.id = a.card_id WHERE a.order_id = '00000000-0000-0000-0000-000000007001' AND v.user_id = '00000000-0000-0000-0000-000000000006'$q$, '3:Blue Lamp/private/10.00/awaiting_delivery');
UPDATE public.orders SET payment_status = 'awaiting_payment' WHERE id = '00000000-0000-0000-0000-000000007001';
UPDATE public.orders SET payment_status = 'paid' WHERE id = '00000000-0000-0000-0000-000000007001';
SELECT public.c('V.03 a repeated payment notice adds nothing', $q$SELECT count(*)::text FROM public.vault_cards WHERE user_id = '00000000-0000-0000-0000-000000000006' AND name = 'Blue Lamp'$q$, '3');
UPDATE public.orders SET payment_status = 'paid', paid_at = now() WHERE id = '00000000-0000-0000-0000-000000007002';
SELECT public.c('V.04 an item sold from a Vault keeps its description, and the record of where it came from', $q$SELECT v.tcg_set || '/' || v.grade || '/' || v.rarity || '/' || (a.source_card_id = '00000000-0000-0000-0000-000000000901')::text FROM public.vault_acquisitions a JOIN public.vault_cards v ON v.id = a.card_id WHERE a.order_id = '00000000-0000-0000-0000-000000007002'$q$, 'Base/9/Holo/true');
SELECT public.c('V.05 the grading certificate and the seller''s private values do not travel with it', $q$SELECT coalesce(v.grading_cert, 'none') || '/' || (coalesce(v.estimated_value, 0) <> 900)::text || '/' || v.purchase_price::text FROM public.vault_cards v WHERE v.id = public.acq('7002')$q$, 'none/true/40.00');
SELECT public.c('V.06 the seller''s own Vault item is not changed by this step', $q$SELECT user_id::text || '/' || visibility || '/' || grading_cert FROM public.vault_cards WHERE id = '00000000-0000-0000-0000-000000000901'$q$, '00000000-0000-0000-0000-000000000005/public/CERT-1');
UPDATE public.orders SET payment_status = 'paid', paid_at = now() WHERE id = '00000000-0000-0000-0000-000000007003';
SELECT public.c('V.07 a live-show order without a listing still gives the buyer the item', $q$SELECT v.name || '/' || v.user_id::text FROM public.vault_cards v WHERE v.id = public.acq('7003')$q$, 'Live pull/00000000-0000-0000-0000-000000000008');
SELECT public.t('V.08 the buyer cannot make an item public or open it to offers or trades while it is on its way', 'authenticated', '00000000-0000-0000-0000-000000000006', $q$WITH u AS (UPDATE public.vault_cards SET visibility = 'public', accept_offers = true, accept_trades = true WHERE id = public.acq('7001') RETURNING visibility, accept_offers, accept_trades) SELECT visibility || accept_offers::text || accept_trades::text FROM u$q$, 'privatefalsefalse');
SELECT public.t('V.09 nor list it for sale', 'authenticated', '00000000-0000-0000-0000-000000000006', $q$WITH i AS (INSERT INTO public.listings(seller_id, title, channel, visibility, vault_card_id) VALUES ('00000000-0000-0000-0000-000000000006', 'resale', 'marketplace', 'public', public.acq('7001')) RETURNING id) SELECT count(*)::text FROM i$q$, 'ERROR: This item is on its way to you%');
SELECT public.t('V.10 another member cannot see someone else''s incoming items', 'authenticated', '00000000-0000-0000-0000-000000000008', $q$SELECT count(*)::text FROM public.vault_acquisitions WHERE order_id = '00000000-0000-0000-0000-000000007001'$q$, '0');
SELECT public.t('V.11 the buyer sees their own', 'authenticated', '00000000-0000-0000-0000-000000000006', $q$SELECT count(*)::text FROM public.vault_acquisitions WHERE order_id = '00000000-0000-0000-0000-000000007001'$q$, '3');
SELECT public.t('V.12 a guest cannot read the record at all', 'anon', NULL, $q$SELECT count(*)::text FROM public.vault_acquisitions$q$, 'ERROR: permission denied%');
SELECT public.t('V.13 a member cannot write the record', 'authenticated', '00000000-0000-0000-0000-000000000006', $q$WITH u AS (UPDATE public.vault_acquisitions SET state = 'owned' WHERE order_id = '00000000-0000-0000-0000-000000007001' RETURNING 1) SELECT count(*)::text FROM u$q$, 'ERROR: permission denied%');
UPDATE public.orders SET status = 'delivered', delivered_at = now() WHERE id = '00000000-0000-0000-0000-000000007001';
SELECT public.c('V.14 delivery lifts the restriction and the items follow the member''s Vault setting', $q$SELECT count(*)::text || ':' || string_agg(DISTINCT a.state || '/' || v.visibility, ',') FROM public.vault_acquisitions a JOIN public.vault_cards v ON v.id = a.card_id WHERE a.order_id = '00000000-0000-0000-0000-000000007001'$q$, '3:owned/public');
SELECT public.t('V.15 after delivery the buyer can open the item to offers', 'authenticated', '00000000-0000-0000-0000-000000000006', $q$WITH u AS (UPDATE public.vault_cards SET accept_offers = true WHERE id = public.acq('7001') RETURNING accept_offers) SELECT accept_offers::text FROM u$q$, 'true');
UPDATE public.orders SET payment_status = 'paid', paid_at = now() WHERE id = '00000000-0000-0000-0000-000000007004';
UPDATE public.orders SET status = 'cancelled' WHERE id = '00000000-0000-0000-0000-000000007004';
SELECT public.c('V.16 a sale cancelled before delivery withdraws the item and keeps the record', $q$SELECT a.state || '/' || v.status || '/' || v.visibility FROM public.vault_acquisitions a JOIN public.vault_cards v ON v.id = a.card_id WHERE a.order_id = '00000000-0000-0000-0000-000000007004'$q$, 'reversed/reversed/private');
SELECT public.t('V.17 the buyer cannot bring a withdrawn item back', 'authenticated', '00000000-0000-0000-0000-000000000008', $q$WITH u AS (UPDATE public.vault_cards SET visibility = 'public', status = 'available' WHERE id = public.acq('7004') RETURNING visibility, status) SELECT visibility || '/' || status FROM u$q$, 'private/reversed');
UPDATE public.orders SET payment_status = 'paid', paid_at = now() WHERE id = '00000000-0000-0000-0000-000000007005';
UPDATE public.orders SET status = 'delivered', delivered_at = now() WHERE id = '00000000-0000-0000-0000-000000007005';
UPDATE public.orders SET payment_status = 'refunded', refunded_at = now() WHERE id = '00000000-0000-0000-0000-000000007005';
SELECT public.c('V.18 a PB Hub order of 2 gives 2 items; a refund after delivery leaves them until a return is verified', $q$SELECT count(*)::text || ':' || string_agg(DISTINCT a.state || '/' || v.status, ',') FROM public.vault_acquisitions a JOIN public.vault_cards v ON v.id = a.card_id WHERE a.order_id = '00000000-0000-0000-0000-000000007005'$q$, '2:owned/available');
UPDATE public.orders SET payment_status = 'failed' WHERE id = '00000000-0000-0000-0000-000000007006';
SELECT public.c('V.19 a failed payment gives nothing', $q$SELECT count(*)::text FROM public.vault_acquisitions WHERE order_id = '00000000-0000-0000-0000-000000007006'$q$, '0');
ALTER TABLE public.vault_acquisitions ADD CONSTRAINT rehearsal_fault CHECK (unit < 0) NOT VALID;
UPDATE public.orders SET payment_status = 'paid', paid_at = now() WHERE id = '00000000-0000-0000-0000-000000007007';
ALTER TABLE public.vault_acquisitions DROP CONSTRAINT rehearsal_fault;
SELECT public.c('V.20 a fault inside this step never stops the payment being recorded, and leaves no half-made item', $q$SELECT o.payment_status || '/' || (SELECT count(*) FROM public.vault_acquisitions a WHERE a.order_id = o.id)::text || '/' || (SELECT count(*) FROM public.vault_cards v WHERE v.user_id = '00000000-0000-0000-0000-000000000007' AND v.name = 'Blue Lamp')::text FROM public.orders o WHERE o.id = '00000000-0000-0000-0000-000000007007'$q$, 'paid/0/0');
SELECT public.c('V.21 the seller''s listings were not touched', $q$SELECT string_agg(title || ':' || quantity::text || ':' || coalesce(closed_by, '-'), ',' ORDER BY id) FROM public.listings WHERE id IN ('00000000-0000-0000-0000-000000000260','00000000-0000-0000-0000-000000000261','00000000-0000-0000-0000-000000000262')$q$, 'Blue Lamp:5:-,Charizard from a Vault:1:-,PB Hub booster:10:-');
-- A Vault offer paid through its order: the buyer receives exactly the items the offer sold.
DO $d$
DECLARE vo public.vault_offers; n int; got int; oid uuid;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  SELECT * INTO vo FROM public.vault_offers o WHERE o.id = '00000000-0000-0000-0000-000000008001' AND o.status = 'accepted' AND o.paid_at IS NULL AND NOT EXISTS (SELECT 1 FROM public.orders x WHERE x.vault_offer_id = o.id) ORDER BY o.created_at LIMIT 1;
  IF vo.id IS NULL THEN INSERT INTO public.t_results(name, ok) VALUES ('V.22 Vault offer payment: NO ACCEPTED VAULT OFFER IN THE REHEARSAL DATA - NOT COVERED', false); RETURN; END IF;
  SELECT count(*) INTO n FROM public.vault_offer_items WHERE offer_id = vo.id;
  INSERT INTO public.orders(vault_offer_id, buyer_id, seller_id, title, amount, shipping_amount, ship_name, ship_address, ship_city, ship_zip, status, payment_status, quantity)
  VALUES (vo.id, vo.buyer_id, vo.owner_id, 'Vault offer', vo.amount_cents / 100.0, 0, 'n', 'a', 'c', 'z', 'pending', 'awaiting_payment', 1) RETURNING id INTO oid;
  UPDATE public.orders SET payment_status = 'paid', paid_at = now(), stripe_payment_intent_id = 'pi_rehearsal_vo' WHERE id = oid;
  SELECT count(*) INTO got FROM public.vault_acquisitions a JOIN public.vault_cards v ON v.id = a.card_id WHERE a.order_id = oid AND v.user_id = vo.buyer_id AND a.source_card_id IN (SELECT card_id FROM public.vault_offer_items WHERE offer_id = vo.id);
  INSERT INTO public.t_results(name, ok) VALUES ('V.22 a paid Vault offer of ' || n || ' item(s) gives the buyer ' || got || ' item(s), and the owner''s are marked sold: ' || (SELECT bool_and(is_sold)::text FROM public.vault_cards WHERE id IN (SELECT card_id FROM public.vault_offer_items WHERE offer_id = vo.id)), n > 0 AND got = n);
END $d$;
