-- Invented people, listings, offers and Vault items for the counteroffer, payment and history checks.
SET session_replication_role = replica;
INSERT INTO auth.users(id) VALUES ('00000000-0000-0000-0000-00000000000e');
INSERT INTO public.profiles(id, username, is_demo) VALUES ('00000000-0000-0000-0000-00000000000e','vaultpay',false);
INSERT INTO public.notification_preferences(user_id) VALUES ('00000000-0000-0000-0000-00000000000e');
INSERT INTO public.vault_settings(user_id, visibility) VALUES ('00000000-0000-0000-0000-00000000000e','public');
INSERT INTO public.vault_offer_settings(user_id, whole_vault_offers) VALUES ('00000000-0000-0000-0000-00000000000e', true);
INSERT INTO public.listings(id, seller_id, title, channel, visibility, is_demo, price, quantity, accepts_offers, is_auction) VALUES
 ('00000000-0000-0000-0000-000000000240','00000000-0000-0000-0000-000000000005','counter then hold','marketplace','public',false,100,1,true,true),
 ('00000000-0000-0000-0000-000000000241','00000000-0000-0000-0000-000000000005','race: buy now and counter acceptance','marketplace','public',false,100,1,true,false),
 ('00000000-0000-0000-0000-000000000242','00000000-0000-0000-0000-000000000005','expired counter','marketplace','public',false,100,1,true,false),
 ('00000000-0000-0000-0000-000000000243','00000000-0000-0000-0000-000000000005','race: two counters accepted at once','marketplace','public',false,100,1,true,false),
 ('00000000-0000-0000-0000-000000000244','00000000-0000-0000-0000-000000000005','buy now against buy now','marketplace','public',false,100,1,true,false);
INSERT INTO public.offers(id, listing_id, buyer_id, buyer_username, seller_id, amount, status, created_at, expires_at) VALUES
 ('00000000-0000-0000-0000-000000003240','00000000-0000-0000-0000-000000000240','00000000-0000-0000-0000-000000000006','b','00000000-0000-0000-0000-000000000005',60,'pending',now(),now() + interval '2 hours'),
 ('00000000-0000-0000-0000-000000003241','00000000-0000-0000-0000-000000000240','00000000-0000-0000-0000-000000000008','b','00000000-0000-0000-0000-000000000005',55,'pending',now(),now() + interval '1 day'),
 ('00000000-0000-0000-0000-000000003242','00000000-0000-0000-0000-000000000241','00000000-0000-0000-0000-000000000006','b','00000000-0000-0000-0000-000000000005',60,'pending',now(),now() + interval '1 day'),
 ('00000000-0000-0000-0000-000000003243','00000000-0000-0000-0000-000000000242','00000000-0000-0000-0000-000000000006','b','00000000-0000-0000-0000-000000000005',60,'pending',now(),now() + interval '1 day'),
 ('00000000-0000-0000-0000-000000003244','00000000-0000-0000-0000-000000000243','00000000-0000-0000-0000-000000000006','b','00000000-0000-0000-0000-000000000005',60,'pending',now(),now() + interval '1 day'),
 ('00000000-0000-0000-0000-000000003245','00000000-0000-0000-0000-000000000243','00000000-0000-0000-0000-000000000008','b','00000000-0000-0000-0000-000000000005',55,'pending',now(),now() + interval '1 day');
SELECT public.t_card(301,'0e','p1 pay','public',true);
SELECT public.t_card(302,'0e','p2 fail then expire','public',true);
SELECT public.t_card(303,'0e','p3 whole a','public',true);
SELECT public.t_card(304,'0e','p4 whole b','public',true);
SELECT public.t_card(305,'0e','p5 left out','public',true,'whole_offer_excluded=true');
SELECT public.t_card(306,'0e','p6 race item against whole','public',true,'whole_offer_excluded=true');
SET session_replication_role = origin;
