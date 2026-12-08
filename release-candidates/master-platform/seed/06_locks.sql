SET session_replication_role = replica;
INSERT INTO public.listings(id, seller_id, title, channel, visibility, is_demo, price, quantity, accepts_offers, is_auction) VALUES
 ('00000000-0000-0000-0000-000000000231','00000000-0000-0000-0000-000000000005','one unit, unpaid buy now','marketplace','public',false,50,1,true,true),
 ('00000000-0000-0000-0000-000000000232','00000000-0000-0000-0000-000000000005','two units, one unpaid','marketplace','public',false,50,2,true,true),
 ('00000000-0000-0000-0000-000000000233','00000000-0000-0000-0000-000000000005','one unit, cancelled order','marketplace','public',false,50,1,true,true),
 ('00000000-0000-0000-0000-000000000234','00000000-0000-0000-0000-000000000005','one unit, paid','marketplace','public',false,50,1,true,true),
 ('00000000-0000-0000-0000-000000000235','00000000-0000-0000-0000-000000000005','race listing','marketplace','public',false,50,1,true,false),
 ('00000000-0000-0000-0000-000000000236','00000000-0000-0000-0000-000000000005','counter listing','marketplace','public',false,100,1,true,false);
INSERT INTO public.orders(id, listing_id, buyer_id, seller_id, title, amount, ship_name, ship_address, ship_city, ship_zip, status, payment_status, quantity) VALUES
 ('00000000-0000-0000-0000-000000002231','00000000-0000-0000-0000-000000000231','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000005','held',50,'n','a','c','z','pending','awaiting_payment',1),
 ('00000000-0000-0000-0000-000000002232','00000000-0000-0000-0000-000000000232','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000005','held',50,'n','a','c','z','pending','awaiting_payment',1),
 ('00000000-0000-0000-0000-000000002233','00000000-0000-0000-0000-000000000233','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000005','gone',50,'n','a','c','z','cancelled','cancelled',1),
 ('00000000-0000-0000-0000-000000002234','00000000-0000-0000-0000-000000000234','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000005','paid',50,'n','a','c','z','pending','paid',1);
INSERT INTO public.offers(id, listing_id, buyer_id, buyer_username, seller_id, amount, status, expires_at) VALUES
 ('00000000-0000-0000-0000-000000003231','00000000-0000-0000-0000-000000000231','00000000-0000-0000-0000-000000000008','b','00000000-0000-0000-0000-000000000005',40,'pending',now() + interval '1 day'),
 ('00000000-0000-0000-0000-000000003235','00000000-0000-0000-0000-000000000235','00000000-0000-0000-0000-000000000008','b','00000000-0000-0000-0000-000000000005',40,'pending',now() + interval '1 day'),
 ('00000000-0000-0000-0000-000000003236','00000000-0000-0000-0000-000000000236','00000000-0000-0000-0000-000000000006','b','00000000-0000-0000-0000-000000000005',60,'pending',now() + interval '1 day'),
 ('00000000-0000-0000-0000-000000003237','00000000-0000-0000-0000-000000000236','00000000-0000-0000-0000-000000000008','b','00000000-0000-0000-0000-000000000005',55,'pending',now() + interval '1 day');
SET session_replication_role = origin;
-- The buyer chose a 6-hour offer one hour ago.
SET session_replication_role = replica;
UPDATE public.offers SET created_at = now() - interval '1 hour', expires_at = now() + interval '5 hours' WHERE id = '00000000-0000-0000-0000-000000003236';
SET session_replication_role = origin;
