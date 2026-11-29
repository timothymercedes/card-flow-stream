CREATE OR REPLACE FUNCTION public.is_staff_viewer()
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$ SELECT auth.uid() IS NOT NULL AND (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner')) $$;
REVOKE EXECUTE ON FUNCTION public.is_staff_viewer() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_staff_viewer() TO anon, authenticated, service_role;

DROP POLICY IF EXISTS "Started seasons visible" ON public.arena_seasons;
CREATE POLICY "Started seasons visible" ON public.arena_seasons FOR SELECT TO anon, authenticated
  USING (starts_at <= now() OR public.is_staff_viewer());
DROP POLICY IF EXISTS "Active providers visible" ON public.insurance_providers;
CREATE POLICY "Active providers visible" ON public.insurance_providers FOR SELECT TO anon, authenticated
  USING (is_active OR public.is_staff_viewer());
DROP POLICY IF EXISTS "Active crate rewards visible" ON public.crate_rewards;
CREATE POLICY "Active crate rewards visible" ON public.crate_rewards FOR SELECT TO anon, authenticated
  USING (is_active OR public.is_staff_viewer());
DROP POLICY IF EXISTS "Active quests visible" ON public.daily_quests;
CREATE POLICY "Active quests visible" ON public.daily_quests FOR SELECT TO anon, authenticated
  USING (is_active OR public.is_staff_viewer());
DROP POLICY IF EXISTS "Non-secret or unlocked achievements visible" ON public.achievements;
CREATE POLICY "Non-secret or unlocked achievements visible" ON public.achievements FOR SELECT TO anon, authenticated
  USING (NOT is_secret
    OR EXISTS (SELECT 1 FROM public.user_achievements ua WHERE ua.achievement_id = achievements.id AND ua.user_id = auth.uid())
    OR public.is_staff_viewer());
DROP POLICY IF EXISTS "Active or own challenges visible" ON public.community_challenges;
CREATE POLICY "Active or own challenges visible" ON public.community_challenges FOR SELECT TO anon, authenticated
  USING (is_active OR created_by = auth.uid() OR public.is_staff_viewer());