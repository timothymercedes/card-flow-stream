-- Invented traders, cards and one proposed trade for the trade value privacy checks.
SET session_replication_role = replica;
INSERT INTO auth.users(id) VALUES ('00000000-0000-0000-0000-00000000000f'), ('00000000-0000-0000-0000-000000000010');
INSERT INTO public.profiles(id, username, is_demo) VALUES ('00000000-0000-0000-0000-00000000000f','tradera',false), ('00000000-0000-0000-0000-000000000010','traderb',false);
INSERT INTO public.notification_preferences(user_id) VALUES ('00000000-0000-0000-0000-00000000000f'), ('00000000-0000-0000-0000-000000000010');
INSERT INTO public.vault_settings(user_id, visibility) VALUES ('00000000-0000-0000-0000-00000000000f','public'), ('00000000-0000-0000-0000-000000000010','public');
INSERT INTO public.vault_cards(id, user_id, name, visibility, accept_trades, condition, market_price, estimated_value, purchase_price) VALUES
 ('00000000-0000-0000-0000-000000000401','00000000-0000-0000-0000-00000000000f','tA','public',true,'NM',700,650,300),
 ('00000000-0000-0000-0000-000000000402','00000000-0000-0000-0000-000000000010','tB','public',true,'LP',200,180,90);
INSERT INTO public.trades(id, from_user, to_user, status) VALUES ('00000000-0000-0000-0000-000000000501','00000000-0000-0000-0000-00000000000f','00000000-0000-0000-0000-000000000010','pending');
INSERT INTO public.trade_items(trade_id, owner_side, owner_id, vault_card_id, card_name, card_value) VALUES
 ('00000000-0000-0000-0000-000000000501','from','00000000-0000-0000-0000-00000000000f','00000000-0000-0000-0000-000000000401','tA',700),
 ('00000000-0000-0000-0000-000000000501','to','00000000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000402','tB',200);
SET session_replication_role = origin;
