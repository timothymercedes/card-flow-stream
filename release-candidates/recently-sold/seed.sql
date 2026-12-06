-- Invented people, listings, shows and orders only. One eligible sale per division and one order per exclusion reason.
SET session_replication_role = replica;
INSERT INTO auth.users(id) VALUES ('00000000-0000-0000-0000-000000000009');
INSERT INTO public.user_roles(user_id, role) VALUES ('00000000-0000-0000-0000-000000000009','admin');
INSERT INTO public.profiles(id, username, shop_name, avatar_url, full_name, phone, address_line1, is_demo) VALUES
 ('00000000-0000-0000-0000-000000000005','cardcorner','Card Corner','https://cdn.test/seller.png','Sally Seller','555-0100','9 Seller Road',false),
 ('00000000-0000-0000-0000-000000000006','private_buyer_name',NULL,'https://cdn.test/buyer.png','Buyer Person','555-0199','1 Test Street',false),
 ('00000000-0000-0000-0000-000000000007','demoseller','Demo Shop',NULL,NULL,NULL,NULL,true),
 ('00000000-0000-0000-0000-000000000003','bannedseller','Banned Shop',NULL,NULL,NULL,NULL,false),
 ('00000000-0000-0000-0000-000000000004','plainseller','  ','http://insecure.test/a.png',NULL,NULL,NULL,false);
INSERT INTO public.user_suspensions(user_id, username, reason, by_admin_id) VALUES ('00000000-0000-0000-0000-000000000003','bannedseller','test','00000000-0000-0000-0000-000000000009');
INSERT INTO public.listings(id, seller_id, title, channel, visibility, is_demo) VALUES
 ('00000000-0000-0000-0000-000000000201','00000000-0000-0000-0000-000000000005','listing 1','marketplace','public',false),
 ('00000000-0000-0000-0000-000000000202','00000000-0000-0000-0000-000000000005','listing 2','pb_store','public',false),
 ('00000000-0000-0000-0000-000000000203','00000000-0000-0000-0000-000000000005','listing 3','marketplace','public',true),
 ('00000000-0000-0000-0000-000000000204','00000000-0000-0000-0000-000000000005','listing 4','marketplace','private',false),
 ('00000000-0000-0000-0000-000000000205','00000000-0000-0000-0000-000000000005','listing 5','marketplace','draft',false),
 ('00000000-0000-0000-0000-000000000206','00000000-0000-0000-0000-000000000005','listing 6','bazaar','public',false);
INSERT INTO public.live_streams(id, seller_id, title, is_private, is_demo, is_active, status) VALUES
 ('00000000-0000-0000-0000-000000000301','00000000-0000-0000-0000-000000000005','Public show',false,false,false,'ended'),('00000000-0000-0000-0000-000000000302','00000000-0000-0000-0000-000000000005','Private show',true,false,false,'ended'),('00000000-0000-0000-0000-000000000303','00000000-0000-0000-0000-000000000005','Demo show',false,true,false,'ended');
CREATE FUNCTION public.t_order(_n int, _title text, _set text DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
DECLARE oid uuid := ('00000000-0000-0000-0000-' || lpad(_n::text, 12, '0'))::uuid;
BEGIN
  INSERT INTO public.orders(id, listing_id, buyer_id, seller_id, title, amount, shipping_amount, tax_cents, ship_name, ship_address, ship_city, ship_zip,
      status, payment_status, paid_at, delivered_at, carrier_delivered_at, shipping_status, item_image_url, tracking_number, stripe_payment_intent_id, stripe_charge_id, order_number, final_charged_total_cents)
  VALUES (oid, '00000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-000000000006', '00000000-0000-0000-0000-000000000005', _title, 25.00, 4.99, 175,
      'Buyer Person', '1 Test Street', 'Buyertown', '10001', 'delivered', 'paid', timestamptz '2026-12-01 10:17+00' - make_interval(hours => _n), now(), now(), 'delivered',
      'https://cdn.test/item' || _n || '.jpg', '1ZTRACK' || _n, 'pi_secret_' || _n, 'ch_secret_' || _n, 'PBL-' || _n, 3174);
  IF _set IS NOT NULL THEN EXECUTE format('UPDATE public.orders SET %s WHERE id = %L', _set, oid); END IF;
END $$;
SELECT public.t_order(1, 'OK marketplace');
SELECT public.t_order(2, 'OK pb store', $s$listing_id='00000000-0000-0000-0000-000000000202'$s$);
SELECT public.t_order(3, 'OK live', $s$listing_id=NULL, stream_id='00000000-0000-0000-0000-000000000301'$s$);
SELECT public.t_order(4, 'OK envelope confirmed by buyer', $s$shipping_status='shipped', delivered_at=NULL, carrier_delivered_at=NULL, buyer_received_at=now()$s$);
SELECT public.t_order(5, 'OK seller without shop name or safe picture', $s$seller_id='00000000-0000-0000-0000-000000000004', item_image_url='http://insecure.test/x.jpg'$s$);
SELECT public.t_order(10, 'X paid but not yet shipped', $s$status='pending', delivered_at=NULL, carrier_delivered_at=NULL, shipping_status='pending_shipment'$s$);
SELECT public.t_order(11, 'X paid and shipped, not delivered', $s$status='shipped', delivered_at=NULL, carrier_delivered_at=NULL, shipping_status='in_transit'$s$);
SELECT public.t_order(12, 'X cancelled', $s$status='cancelled', payment_status='cancelled', paid_at=NULL$s$);
SELECT public.t_order(13, 'X cancelled after payment', $s$status='cancelled'$s$);
SELECT public.t_order(14, 'X cancelled and refunded', $s$status='cancelled', payment_status='refunded', refunded_amount=25, refunded_at=now()$s$);
SELECT public.t_order(15, 'X unpaid', $s$payment_status='awaiting_payment', paid_at=NULL$s$);
SELECT public.t_order(16, 'X payment failed', $s$payment_status='failed', paid_at=NULL, payment_failed_at=now()$s$);
SELECT public.t_order(17, 'X marked paid without a payment time', $s$paid_at=NULL$s$);
SELECT public.t_order(18, 'X partial refund', $s$refunded_amount=5$s$);
SELECT public.t_order(19, 'X refund time recorded', $s$refunded_at=now()$s$);
SELECT public.t_order(20, 'X tax refunded', $s$refunded_tax_cents=10$s$);
SELECT public.t_order(21, 'X delivered then refunded', $s$payment_status='refunded', refunded_amount=25, refunded_at=now()$s$);
SELECT public.t_order(22, 'X giveaway', $s$is_giveaway=true$s$);
SELECT public.t_order(23, 'X zero price', $s$amount=0$s$);
SELECT public.t_order(24, 'X open dispute');
SELECT public.t_order(25, 'X closed dispute');
SELECT public.t_order(26, 'X replacement order from a dispute');
SELECT public.t_order(27, 'X pending cancellation request');
SELECT public.t_order(28, 'X declined cancellation request');
SELECT public.t_order(29, 'X refund recovery case');
SELECT public.t_order(30, 'X returned to seller', $s$shipping_status='returned'$s$);
SELECT public.t_order(31, 'X lost package', $s$shipping_status='lost_package', lost_marked_at=now()$s$);
SELECT public.t_order(32, 'X delivery failed', $s$shipping_status='delivery_failed'$s$);
SELECT public.t_order(33, 'X insurance claim', $s$insurance_status='claim_pending'$s$);
SELECT public.t_order(34, 'X demo listing', $s$listing_id='00000000-0000-0000-0000-000000000203'$s$);
SELECT public.t_order(35, 'X private listing', $s$listing_id='00000000-0000-0000-0000-000000000204'$s$);
SELECT public.t_order(36, 'X draft listing', $s$listing_id='00000000-0000-0000-0000-000000000205'$s$);
SELECT public.t_order(37, 'X private show', $s$listing_id=NULL, stream_id='00000000-0000-0000-0000-000000000302'$s$);
SELECT public.t_order(38, 'X demo show', $s$listing_id=NULL, stream_id='00000000-0000-0000-0000-000000000303'$s$);
SELECT public.t_order(39, 'X demo seller', $s$seller_id='00000000-0000-0000-0000-000000000007'$s$);
SELECT public.t_order(40, 'X suspended seller', $s$seller_id='00000000-0000-0000-0000-000000000003'$s$);
SELECT public.t_order(41, 'X no listing and no show', $s$listing_id=NULL$s$);
SELECT public.t_order(42, 'X listing no longer exists', $s$listing_id='00000000-0000-0000-0000-000000000999'$s$);
SELECT public.t_order(43, 'X bazaar-channel listing in the shared orders table', $s$listing_id='00000000-0000-0000-0000-000000000206'$s$);
SELECT public.t_order(44, 'X delivered with no delivery evidence', $s$delivered_at=NULL, carrier_delivered_at=NULL$s$);
SELECT public.t_order(45, 'X private listing sold in a public show', $s$listing_id='00000000-0000-0000-0000-000000000204', stream_id='00000000-0000-0000-0000-000000000301', amount=26$s$);
INSERT INTO public.disputes(order_id, reporter_id, reporter_username, reason, description, status, lifecycle_status, buyer_id, seller_id) VALUES ('00000000-0000-0000-0000-000000000024','00000000-0000-0000-0000-000000000006','private_buyer_name','r','d','open','opened','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000005'),('00000000-0000-0000-0000-000000000025','00000000-0000-0000-0000-000000000006','private_buyer_name','r','d','closed','rejected','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000005');
INSERT INTO public.disputes(order_id, rebook_order_id, reporter_id, reporter_username, reason, description, status, lifecycle_status) VALUES ('00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000026','00000000-0000-0000-0000-000000000006','private_buyer_name','r','d','closed','resolved_rebook');
INSERT INTO public.order_cancellations(order_id, requested_by, requested_by_role, reason, status) VALUES ('00000000-0000-0000-0000-000000000027','00000000-0000-0000-0000-000000000006','buyer','r','pending'),('00000000-0000-0000-0000-000000000028','00000000-0000-0000-0000-000000000006','buyer','r','declined');
INSERT INTO public.refund_recovery_cases(case_key, environment, order_id, seller_id, status, refund_cents) VALUES ('casekey0029','live','00000000-0000-0000-0000-000000000029','00000000-0000-0000-0000-000000000005','refund_pending',2500);
INSERT INTO public.bazaar_stores(id, slug, name, owner_id, logo_url, status) VALUES
 ('00000000-0000-0000-0000-000000000401','direct','PB Bazaar Direct','00000000-0000-0000-0000-000000000009','https://cdn.test/store.png','active'),('00000000-0000-0000-0000-000000000402','closed','Suspended Store','00000000-0000-0000-0000-000000000009',NULL,'suspended');
INSERT INTO public.bazaar_products(id, store_id, title, status) VALUES ('00000000-0000-0000-0000-000000000411','00000000-0000-0000-0000-000000000401','p','published'),('00000000-0000-0000-0000-000000000412','00000000-0000-0000-0000-000000000401','p','archived'),('00000000-0000-0000-0000-000000000413','00000000-0000-0000-0000-000000000402','p','published');
INSERT INTO public.bazaar_orders(id, buyer_id, store_id, source, status, environment, currency, subtotal_cents, total_cents, tax_calculation_status, tax_provider, tax_jurisdiction, shipping_name, shipping_line1, shipping_phone, paid_at) VALUES ('00000000-0000-0000-0000-000000000501','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000401','cart','delivered','live','usd',1999,2599,'quoted_verified','stripe_tax','US-NY','Buyer Person','1 Test Street','555-0199',timestamptz '2026-11-20 08:40+00');
INSERT INTO public.bazaar_order_items(order_id, product_id, variant_id, title, image_url, quantity, unit_price_cents, line_total_cents) VALUES ('00000000-0000-0000-0000-000000000501','00000000-0000-0000-0000-000000000411','00000000-0000-0000-0000-000000000420','OK bazaar real payment','https://cdn.test/bz1.jpg',1,1999,1999);
INSERT INTO public.bazaar_orders(id, buyer_id, store_id, source, status, environment, currency, subtotal_cents, total_cents, tax_calculation_status, tax_provider, tax_jurisdiction, shipping_name, shipping_line1, shipping_phone, paid_at) VALUES ('00000000-0000-0000-0000-000000000502','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000401','cart','delivered','sandbox','usd',1999,2599,'quoted_verified','stripe_tax','US-NY','Buyer Person','1 Test Street','555-0199',timestamptz '2026-11-20 08:40+00');
INSERT INTO public.bazaar_order_items(order_id, product_id, variant_id, title, image_url, quantity, unit_price_cents, line_total_cents) VALUES ('00000000-0000-0000-0000-000000000502','00000000-0000-0000-0000-000000000411','00000000-0000-0000-0000-000000000420','X bazaar test payment (the only kind today)','https://cdn.test/bz2.jpg',1,1999,1999);
INSERT INTO public.bazaar_orders(id, buyer_id, store_id, source, status, environment, currency, subtotal_cents, total_cents, tax_calculation_status, tax_provider, tax_jurisdiction, shipping_name, shipping_line1, shipping_phone, paid_at) VALUES ('00000000-0000-0000-0000-000000000503','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000401','cart','awaiting_fulfillment_approval','live','usd',1999,2599,'quoted_verified','stripe_tax','US-NY','Buyer Person','1 Test Street','555-0199',timestamptz '2026-11-20 08:40+00');
INSERT INTO public.bazaar_order_items(order_id, product_id, variant_id, title, image_url, quantity, unit_price_cents, line_total_cents) VALUES ('00000000-0000-0000-0000-000000000503','00000000-0000-0000-0000-000000000411','00000000-0000-0000-0000-000000000420','X bazaar awaiting fulfillment approval','https://cdn.test/bz3.jpg',1,1999,1999);
INSERT INTO public.bazaar_orders(id, buyer_id, store_id, source, status, environment, currency, subtotal_cents, total_cents, tax_calculation_status, tax_provider, tax_jurisdiction, shipping_name, shipping_line1, shipping_phone, paid_at) VALUES ('00000000-0000-0000-0000-000000000504','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000401','cart','canceled','live','usd',1999,2599,'quoted_verified','stripe_tax','US-NY','Buyer Person','1 Test Street','555-0199',timestamptz '2026-11-20 08:40+00');
INSERT INTO public.bazaar_order_items(order_id, product_id, variant_id, title, image_url, quantity, unit_price_cents, line_total_cents) VALUES ('00000000-0000-0000-0000-000000000504','00000000-0000-0000-0000-000000000411','00000000-0000-0000-0000-000000000420','X bazaar canceled','https://cdn.test/bz4.jpg',1,1999,1999);
INSERT INTO public.bazaar_orders(id, buyer_id, store_id, source, status, environment, currency, subtotal_cents, total_cents, tax_calculation_status, tax_provider, tax_jurisdiction, shipping_name, shipping_line1, shipping_phone, paid_at) VALUES ('00000000-0000-0000-0000-000000000505','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000401','cart','delivered','live','usd',1999,2599,'quoted_verified','stripe_tax','US-NY','Buyer Person','1 Test Street','555-0199',NULL);
INSERT INTO public.bazaar_order_items(order_id, product_id, variant_id, title, image_url, quantity, unit_price_cents, line_total_cents) VALUES ('00000000-0000-0000-0000-000000000505','00000000-0000-0000-0000-000000000411','00000000-0000-0000-0000-000000000420','X bazaar delivered without payment time','https://cdn.test/bz5.jpg',1,1999,1999);
INSERT INTO public.bazaar_orders(id, buyer_id, store_id, source, status, environment, currency, subtotal_cents, total_cents, tax_calculation_status, tax_provider, tax_jurisdiction, shipping_name, shipping_line1, shipping_phone, paid_at) VALUES ('00000000-0000-0000-0000-000000000506','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000402','cart','delivered','live','usd',1999,2599,'quoted_verified','stripe_tax','US-NY','Buyer Person','1 Test Street','555-0199',timestamptz '2026-11-20 08:40+00');
INSERT INTO public.bazaar_order_items(order_id, product_id, variant_id, title, image_url, quantity, unit_price_cents, line_total_cents) VALUES ('00000000-0000-0000-0000-000000000506','00000000-0000-0000-0000-000000000413','00000000-0000-0000-0000-000000000420','X bazaar suspended store','https://cdn.test/bz6.jpg',1,1999,1999);
INSERT INTO public.bazaar_orders(id, buyer_id, store_id, source, status, environment, currency, subtotal_cents, total_cents, tax_calculation_status, tax_provider, tax_jurisdiction, shipping_name, shipping_line1, shipping_phone, paid_at) VALUES ('00000000-0000-0000-0000-000000000507','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000401','cart','delivered','live','usd',1999,2599,'quoted_verified','stripe_tax','US-NY','Buyer Person','1 Test Street','555-0199',timestamptz '2026-11-20 08:40+00');
INSERT INTO public.bazaar_order_items(order_id, product_id, variant_id, title, image_url, quantity, unit_price_cents, line_total_cents) VALUES ('00000000-0000-0000-0000-000000000507','00000000-0000-0000-0000-000000000412','00000000-0000-0000-0000-000000000420','X bazaar archived product','https://cdn.test/bz7.jpg',1,1999,1999);
INSERT INTO public.bazaar_orders(id, buyer_id, store_id, source, status, environment, currency, subtotal_cents, total_cents, tax_calculation_status, tax_provider, tax_jurisdiction, shipping_name, shipping_line1, shipping_phone, paid_at) VALUES ('00000000-0000-0000-0000-000000000508','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000401','cart','payment_failed','live','usd',1999,2599,'quoted_verified','stripe_tax','US-NY','Buyer Person','1 Test Street','555-0199',NULL);
INSERT INTO public.bazaar_order_items(order_id, product_id, variant_id, title, image_url, quantity, unit_price_cents, line_total_cents) VALUES ('00000000-0000-0000-0000-000000000508','00000000-0000-0000-0000-000000000411','00000000-0000-0000-0000-000000000420','X bazaar payment failed','https://cdn.test/bz8.jpg',1,1999,1999);
INSERT INTO public.bazaar_orders(id, buyer_id, store_id, source, status, environment, currency, subtotal_cents, total_cents, tax_calculation_status, tax_provider, tax_jurisdiction, shipping_name, shipping_line1, shipping_phone, paid_at) VALUES ('00000000-0000-0000-0000-000000000509','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000401','cart','expired','live','usd',1999,2599,'quoted_verified','stripe_tax','US-NY','Buyer Person','1 Test Street','555-0199',NULL);
INSERT INTO public.bazaar_order_items(order_id, product_id, variant_id, title, image_url, quantity, unit_price_cents, line_total_cents) VALUES ('00000000-0000-0000-0000-000000000509','00000000-0000-0000-0000-000000000411','00000000-0000-0000-0000-000000000420','X bazaar expired','https://cdn.test/bz9.jpg',1,1999,1999);
INSERT INTO public.bazaar_orders(id, buyer_id, store_id, source, status, environment, currency, subtotal_cents, total_cents, tax_calculation_status, tax_provider, tax_jurisdiction, shipping_name, shipping_line1, shipping_phone, paid_at) VALUES ('00000000-0000-0000-0000-000000000510','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000401','cart','shipped','live','usd',1999,2599,'quoted_verified','stripe_tax','US-NY','Buyer Person','1 Test Street','555-0199',timestamptz '2026-11-20 08:40+00');
INSERT INTO public.bazaar_order_items(order_id, product_id, variant_id, title, image_url, quantity, unit_price_cents, line_total_cents) VALUES ('00000000-0000-0000-0000-000000000510','00000000-0000-0000-0000-000000000411','00000000-0000-0000-0000-000000000420','X bazaar shipped not delivered','https://cdn.test/bz10.jpg',1,1999,1999);
INSERT INTO public.bazaar_orders(id, buyer_id, store_id, source, status, environment, currency, subtotal_cents, total_cents, tax_calculation_status, tax_provider, tax_jurisdiction, shipping_name, shipping_line1, shipping_phone, paid_at) VALUES ('00000000-0000-0000-0000-000000000511','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000401','cart','paid_inventory_exception','live','usd',1999,2599,'quoted_verified','stripe_tax','US-NY','Buyer Person','1 Test Street','555-0199',timestamptz '2026-11-20 08:40+00');
INSERT INTO public.bazaar_order_items(order_id, product_id, variant_id, title, image_url, quantity, unit_price_cents, line_total_cents) VALUES ('00000000-0000-0000-0000-000000000511','00000000-0000-0000-0000-000000000411','00000000-0000-0000-0000-000000000420','X bazaar paid stock problem','https://cdn.test/bz11.jpg',1,1999,1999);
SET session_replication_role = origin;
