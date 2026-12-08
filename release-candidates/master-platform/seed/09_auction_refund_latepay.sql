-- Invented auctions, offers, a refunding owner and helper lookups for the auction lock, late payment and refunded-item checks.
SET session_replication_role = replica;
INSERT INTO auth.users(id) VALUES ('00000000-0000-0000-0000-000000000011');
INSERT INTO public.profiles(id, username, is_demo) VALUES ('00000000-0000-0000-0000-000000000011','restorer',false);
INSERT INTO public.notification_preferences(user_id) VALUES ('00000000-0000-0000-0000-000000000011');
INSERT INTO public.vault_settings(user_id, visibility) VALUES ('00000000-0000-0000-0000-000000000011','public');
INSERT INTO public.vault_cards(id, user_id, name, visibility, accept_offers, accept_trades) VALUES
 ('00000000-0000-0000-0000-000000000601','00000000-0000-0000-0000-000000000011','r1','public',true,true), ('00000000-0000-0000-0000-000000000602','00000000-0000-0000-0000-000000000011','r2','public',true,true), ('00000000-0000-0000-0000-000000000603','00000000-0000-0000-0000-000000000011','r3','public',true,true),
 ('00000000-0000-0000-0000-000000000604','00000000-0000-0000-0000-000000000011','r4','public',true,true), ('00000000-0000-0000-0000-000000000605','00000000-0000-0000-0000-000000000011','r5','public',true,true), ('00000000-0000-0000-0000-000000000606','00000000-0000-0000-0000-000000000005','auction trade card','public',false,true);
INSERT INTO public.listings(id, seller_id, title, channel, visibility, is_demo, price, quantity, accepts_offers, is_auction, listing_type, auction_status, starting_bid, current_bid, auction_ends_at, vault_card_id) VALUES
 ('00000000-0000-0000-0000-000000000250','00000000-0000-0000-0000-000000000005','auction: bid then offers','marketplace','public',false,100,1,true,true,'auction','active',10,10,now() + interval '1 day',NULL),
 ('00000000-0000-0000-0000-000000000251','00000000-0000-0000-0000-000000000005','auction: offer accepted first','marketplace','public',false,100,1,true,true,'auction','active',10,10,now() + interval '1 day',NULL),
 ('00000000-0000-0000-0000-000000000252','00000000-0000-0000-0000-000000000005','auction: trade after bid','marketplace','public',false,100,1,true,true,'auction','active',10,10,now() + interval '1 day','00000000-0000-0000-0000-000000000606'),
 ('00000000-0000-0000-0000-000000000253','00000000-0000-0000-0000-000000000005','auction: no bids','marketplace','public',false,100,1,true,true,'auction','active',10,10,now() + interval '1 day',NULL),
 ('00000000-0000-0000-0000-000000000254','00000000-0000-0000-0000-000000000005','auction: earlier bid and waiting offers','marketplace','public',false,100,1,true,true,'auction','active',10,15,now() + interval '1 day',NULL),
 ('00000000-0000-0000-0000-000000000255','00000000-0000-0000-0000-000000000005','auction: race','marketplace','public',false,100,1,true,true,'auction','active',10,10,now() + interval '1 day',NULL);
INSERT INTO public.listing_bids(listing_id, user_id, username, amount) VALUES ('00000000-0000-0000-0000-000000000254','00000000-0000-0000-0000-00000000000f','tradera',15);
INSERT INTO public.offers(id, listing_id, buyer_id, buyer_username, seller_id, amount, status, counter_amount, created_at, expires_at) VALUES
 ('00000000-0000-0000-0000-000000003250','00000000-0000-0000-0000-000000000250','00000000-0000-0000-0000-000000000010','traderb','00000000-0000-0000-0000-000000000005',40,'pending',NULL,now(),now() + interval '6 hours'),
 ('00000000-0000-0000-0000-000000003251','00000000-0000-0000-0000-000000000251','00000000-0000-0000-0000-000000000010','traderb','00000000-0000-0000-0000-000000000005',40,'pending',NULL,now(),now() + interval '6 hours'),
 ('00000000-0000-0000-0000-000000003253','00000000-0000-0000-0000-000000000253','00000000-0000-0000-0000-000000000010','traderb','00000000-0000-0000-0000-000000000005',40,'pending',NULL,now(),now() + interval '6 hours'),
 ('00000000-0000-0000-0000-000000003254','00000000-0000-0000-0000-000000000254','00000000-0000-0000-0000-000000000010','traderb','00000000-0000-0000-0000-000000000005',40,'pending',NULL,now(),now() + interval '6 hours'),
 ('00000000-0000-0000-0000-000000003255','00000000-0000-0000-0000-000000000254','00000000-0000-0000-0000-000000000007','follower','00000000-0000-0000-0000-000000000005',41,'countered',80,now(),now() + interval '6 hours'),
 ('00000000-0000-0000-0000-000000003256','00000000-0000-0000-0000-000000000255','00000000-0000-0000-0000-000000000010','traderb','00000000-0000-0000-0000-000000000005',40,'pending',NULL,now(),now() + interval '6 hours');
SET session_replication_role = origin;
-- Rehearsal helpers: the newest Vault offer on an item, and one step that takes a Vault offer to "paid".
CREATE FUNCTION public.t_vo(_card uuid) RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT o.id FROM public.vault_offers o JOIN public.vault_offer_items i ON i.offer_id = o.id WHERE i.card_id = _card ORDER BY o.created_at DESC LIMIT 1 $$;
CREATE FUNCTION public.t_pay_vo(_card uuid, _intent text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE oid uuid := public.t_vo(_card); o public.vault_offers;
BEGIN
  SELECT * INTO o FROM public.vault_offers WHERE id = oid;
  INSERT INTO public.orders(vault_offer_id, buyer_id, seller_id, title, amount, shipping_amount, ship_name, ship_address, ship_city, ship_zip, status, payment_status, quantity)
  VALUES (oid, o.buyer_id, o.owner_id, 'Vault offer', o.amount_cents / 100.0, 0, 'n', 'a', 'c', 'z', 'pending', 'awaiting_payment', 1);
  UPDATE public.orders SET payment_status = 'paid', paid_at = now(), stripe_payment_intent_id = _intent WHERE vault_offer_id = oid;
  RETURN (SELECT is_sold::text FROM public.vault_cards WHERE id = _card);
END $$;
GRANT EXECUTE ON FUNCTION public.t_vo(uuid), public.t_pay_vo(uuid, text) TO service_role, authenticated;
