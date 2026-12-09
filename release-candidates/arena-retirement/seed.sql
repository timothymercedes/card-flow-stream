-- Invented Arena history for two invented members (rehearsal only).
SET session_replication_role = replica; -- invented rows need no real accounts or Vault cards behind them
INSERT INTO public.arena_companions (id, user_id, vault_card_id, name) VALUES
  ('00000000-0000-4000-8000-00000000c001', :'ann', gen_random_uuid(), 'Ember'), ('00000000-0000-4000-8000-00000000c002', :'ann', gen_random_uuid(), 'Tide'),
  ('00000000-0000-4000-8000-00000000c003', :'ben', gen_random_uuid(), 'Moss'), ('00000000-0000-4000-8000-00000000c004', :'ben', gen_random_uuid(), 'Spare');
INSERT INTO public.arena_battles (challenger_id, opponent_id, challenger_companion_id, opponent_companion_id, winner_companion_id) VALUES
  (:'ann', :'ben', '00000000-0000-4000-8000-00000000c001', '00000000-0000-4000-8000-00000000c003', '00000000-0000-4000-8000-00000000c001'),
  (:'ben', :'ann', '00000000-0000-4000-8000-00000000c003', '00000000-0000-4000-8000-00000000c002', '00000000-0000-4000-8000-00000000c003');
INSERT INTO public.arena_badges (user_id, badge_key) VALUES (:'ann', 'first_win');
INSERT INTO public.arena_user_cosmetics (user_id, cosmetic_key, cosmetic_type) VALUES (:'ann', 'gold_aura', 'aura');
INSERT INTO public.arena_seasons (name) VALUES ('Season One');
INSERT INTO public.arena_set_rewards (user_id, set_key, set_name, category) VALUES (:'ann', 'base', 'Base Set', 'pokemon');
INSERT INTO public.arena_feed_posts (user_id, caption) VALUES (:'ben', 'Good match');
SET session_replication_role = origin;
