-- Invented people and items only.
SET session_replication_role = replica;
INSERT INTO auth.users(id) SELECT ('00000000-0000-0000-0000-0000000000' || x)::uuid FROM unnest(ARRAY['01','02','05','06','07','08','0a','0b','0c','0d']) x;
INSERT INTO public.profiles(id, username, is_demo) VALUES
 ('00000000-0000-0000-0000-000000000001','theowner',false), ('00000000-0000-0000-0000-000000000002','anadmin',false),
 ('00000000-0000-0000-0000-000000000005','sally',false), ('00000000-0000-0000-0000-000000000006','buyerx',false),
 ('00000000-0000-0000-0000-000000000007','follower',false), ('00000000-0000-0000-0000-000000000008','stranger',false),
 ('00000000-0000-0000-0000-00000000000a','blocked',false), ('00000000-0000-0000-0000-00000000000b','privatevault',false),
 ('00000000-0000-0000-0000-00000000000c','wholeowner',false), ('00000000-0000-0000-0000-00000000000d','quietfan',false);
INSERT INTO public.user_roles(user_id, role) VALUES ('00000000-0000-0000-0000-000000000001','owner'), ('00000000-0000-0000-0000-000000000002','admin');
INSERT INTO public.notification_preferences(user_id) SELECT id FROM public.profiles;
UPDATE public.notification_preferences SET cat_social = false WHERE user_id = '00000000-0000-0000-0000-00000000000d';
INSERT INTO public.vault_settings(user_id, visibility) VALUES ('00000000-0000-0000-0000-000000000005','public'), ('00000000-0000-0000-0000-00000000000b','private'), ('00000000-0000-0000-0000-00000000000c','public');
INSERT INTO public.follows(follower_id, followee_id) VALUES ('00000000-0000-0000-0000-000000000007','00000000-0000-0000-0000-000000000005');
INSERT INTO public.user_blocks(blocker_id, blocked_id) VALUES ('00000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-00000000000a');
INSERT INTO public.listings(id, seller_id, title, channel, visibility, is_demo) VALUES ('00000000-0000-0000-0000-000000000201','00000000-0000-0000-0000-000000000005','listed vault item','marketplace','public',false);
CREATE FUNCTION public.t_card(_n int, _owner text, _name text, _vis text, _offers boolean, _set text DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
DECLARE cid uuid := ('00000000-0000-0000-0000-' || lpad(_n::text, 12, '0'))::uuid;
BEGIN
  INSERT INTO public.vault_cards(id, user_id, name, visibility, accept_offers, is_sold, is_demo, purchase_price, estimated_value, market_price)
  VALUES (cid, ('00000000-0000-0000-0000-0000000000' || _owner)::uuid, _name, _vis, _offers, false, false, 500, 900, 950);
  IF _set IS NOT NULL THEN EXECUTE format('UPDATE public.vault_cards SET %s WHERE id = %L', _set, cid); END IF;
END $$;
SELECT public.t_card(101,'05','c1 public offers','public',true);
SELECT public.t_card(102,'05','c2 followers','followers',false);
SELECT public.t_card(103,'05','c3 private offers','private',true);
SELECT public.t_card(104,'05','c4 public no offers','public',false);
SELECT public.t_card(106,'05','c6 sold','public',true,'is_sold=true');
SELECT public.t_card(107,'05','c7 listed','public',true,$s$listed_listing_id='00000000-0000-0000-0000-000000000201'$s$);
SELECT public.t_card(109,'05','c9 race','public',true);
SELECT public.t_card(110,'05','c10 counter','public',true);
SELECT public.t_card(111,'05','c11 switch off','public',true);
SELECT public.t_card(120,'0b','d1 public item in private vault','public',true);
SELECT public.t_card(201,'0c','w1','public',true);
SELECT public.t_card(202,'0c','w2','public',true);
SELECT public.t_card(203,'0c','w3 left out by owner','public',true);
SELECT public.t_card(204,'0c','w4 private','private',true);
SELECT public.t_card(205,'0c','w5 no offers','public',false);
SELECT public.t_card(206,'0c','w6 sold','public',true,'is_sold=true');
SELECT public.t_card(207,'0c','w7 listed','public',true,$s$listed_listing_id='00000000-0000-0000-0000-000000000201'$s$);
SET session_replication_role = origin;
