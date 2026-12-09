-- Production undo: gives browsers back exactly the Arena write permissions read from the live database on
-- Dec 9 2026 (before the retirement). It deletes nothing. Re-opening these is only useful together with
-- restoring the Arena screens from version history.
BEGIN;
GRANT DELETE, INSERT, TRUNCATE, UPDATE ON public.arena_badges TO anon;
GRANT DELETE, INSERT, TRUNCATE, UPDATE ON public.arena_badges TO authenticated;
GRANT DELETE, INSERT, TRUNCATE, UPDATE ON public.arena_battles TO anon;
GRANT DELETE, INSERT, TRUNCATE, UPDATE ON public.arena_battles TO authenticated;
GRANT DELETE, TRUNCATE ON public.arena_companions TO anon;
GRANT DELETE, TRUNCATE ON public.arena_companions TO authenticated;
GRANT DELETE, INSERT, TRUNCATE, UPDATE ON public.arena_daily_claims TO anon;
GRANT DELETE, INSERT, TRUNCATE, UPDATE ON public.arena_daily_claims TO authenticated;
GRANT DELETE, INSERT, TRUNCATE, UPDATE ON public.arena_feed_comments TO anon;
GRANT DELETE, INSERT, TRUNCATE, UPDATE ON public.arena_feed_comments TO authenticated;
GRANT DELETE, INSERT, TRUNCATE, UPDATE ON public.arena_feed_likes TO anon;
GRANT DELETE, INSERT, TRUNCATE, UPDATE ON public.arena_feed_likes TO authenticated;
GRANT DELETE, INSERT, TRUNCATE, UPDATE ON public.arena_feed_posts TO anon;
GRANT DELETE, INSERT, TRUNCATE, UPDATE ON public.arena_feed_posts TO authenticated;
GRANT DELETE, INSERT, TRUNCATE, UPDATE ON public.arena_mission_claims TO anon;
GRANT DELETE, INSERT, TRUNCATE, UPDATE ON public.arena_mission_claims TO authenticated;
GRANT DELETE, INSERT, TRUNCATE, UPDATE ON public.arena_seasons TO anon;
GRANT DELETE, INSERT, TRUNCATE, UPDATE ON public.arena_seasons TO authenticated;
GRANT DELETE, INSERT, TRUNCATE, UPDATE ON public.arena_set_rewards TO anon;
GRANT DELETE, INSERT, TRUNCATE, UPDATE ON public.arena_set_rewards TO authenticated;
GRANT TRUNCATE ON public.arena_user_cosmetics TO anon;
GRANT TRUNCATE ON public.arena_user_cosmetics TO authenticated;
COMMIT;
