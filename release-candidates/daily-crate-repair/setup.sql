\i live-defs.sql
\i ../rewards-repair/live-defs.sql
REVOKE ALL ON FUNCTION public.award_xp(integer,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.open_daily_crate() FROM PUBLIC, anon; GRANT EXECUTE ON FUNCTION public.open_daily_crate() TO authenticated;
ALTER TABLE public.user_rewards ADD CONSTRAINT user_rewards_user_id_reward_slug_key UNIQUE USING INDEX user_rewards_user_id_reward_slug_key;
