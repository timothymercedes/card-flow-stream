-- Throwaway rehearsal only: the wheel step and its two grant steps exactly as they run live (read Dec 9 2026).
\i live-defs.sql
\i live-award-credits.sql
\i ../rewards-repair/live-defs.sql
REVOKE ALL ON FUNCTION public.award_xp(integer,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.spin_collection_wheel(text,text) FROM PUBLIC, anon; GRANT EXECUTE ON FUNCTION public.spin_collection_wheel(text,text) TO authenticated;
ALTER TABLE public.user_rewards ADD CONSTRAINT user_rewards_user_id_reward_slug_key UNIQUE USING INDEX user_rewards_user_id_reward_slug_key;
