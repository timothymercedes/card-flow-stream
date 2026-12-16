-- Keeps the currently published app working between acceptance and publication: it still reads these two
-- non-sensitive settings directly (the new app reads them through reviewed steps). Rehearsed with the published code.
GRANT SELECT (member_limit) ON public.chat_group_config TO authenticated;
DROP POLICY IF EXISTS "Signed-in members read the group size setting" ON public.chat_group_config;
CREATE POLICY "Signed-in members read the group size setting" ON public.chat_group_config FOR SELECT TO authenticated USING (true);

GRANT SELECT (id, allowance_per_week, duration_minutes, updated_at) ON public.live_show_boost_settings TO authenticated;
DROP POLICY IF EXISTS "Signed-in members read live-show boost allowance" ON public.live_show_boost_settings;
CREATE POLICY "Signed-in members read live-show boost allowance" ON public.live_show_boost_settings FOR SELECT TO authenticated USING (true);