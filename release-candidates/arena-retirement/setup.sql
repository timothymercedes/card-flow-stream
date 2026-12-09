-- Rehearsal only. Puts the Arena tables' browser permissions exactly as read from the live database, then
-- seeds invented members with Arena history. No live row is involved.
REVOKE ALL ON public.arena_badges, public.arena_battles, public.arena_companions, public.arena_daily_claims, public.arena_feed_comments, public.arena_feed_likes, public.arena_feed_posts, public.arena_mission_claims, public.arena_seasons, public.arena_set_rewards, public.arena_user_cosmetics FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.arena_badges, public.arena_companions, public.arena_daily_claims, public.arena_feed_comments, public.arena_feed_likes, public.arena_feed_posts, public.arena_mission_claims, public.arena_seasons, public.arena_set_rewards, public.arena_user_cosmetics TO anon, authenticated;
\i recovery.sql
-- Row security and rules exactly as read from the live database on Dec 9 2026 (the structure copy carries none).
ALTER TABLE public.arena_badges ENABLE ROW LEVEL SECURITY; ALTER TABLE public.arena_battles ENABLE ROW LEVEL SECURITY; ALTER TABLE public.arena_companions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arena_daily_claims ENABLE ROW LEVEL SECURITY; ALTER TABLE public.arena_feed_comments ENABLE ROW LEVEL SECURITY; ALTER TABLE public.arena_feed_likes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arena_feed_posts ENABLE ROW LEVEL SECURITY; ALTER TABLE public.arena_mission_claims ENABLE ROW LEVEL SECURITY; ALTER TABLE public.arena_seasons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arena_set_rewards ENABLE ROW LEVEL SECURITY; ALTER TABLE public.arena_user_cosmetics ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Arena badges visible unless blocked" ON public.arena_badges FOR SELECT TO anon, authenticated USING (social_users_unblocked(user_id));
CREATE POLICY "Participants can view their battles" ON public.arena_battles FOR SELECT TO authenticated USING (((auth.uid() = challenger_id) OR (auth.uid() = opponent_id)));
CREATE POLICY "Owners delete own companions" ON public.arena_companions FOR DELETE TO authenticated USING ((auth.uid() = user_id));
CREATE POLICY "Owners view own companions" ON public.arena_companions FOR SELECT TO authenticated USING ((auth.uid() = user_id));
CREATE POLICY "Daily claims self read" ON public.arena_daily_claims FOR SELECT TO authenticated USING ((auth.uid() = user_id));
CREATE POLICY "Feed comments visible unless blocked" ON public.arena_feed_comments FOR SELECT TO authenticated USING (((user_id = auth.uid()) OR (NOT (EXISTS ( SELECT 1 FROM user_blocks b WHERE (((b.blocker_id = auth.uid()) AND (b.blocked_id = arena_feed_comments.user_id)) OR ((b.blocker_id = arena_feed_comments.user_id) AND (b.blocked_id = auth.uid()))))))));
CREATE POLICY "Users can comment as themselves" ON public.arena_feed_comments FOR INSERT TO authenticated WITH CHECK ((auth.uid() = user_id));
CREATE POLICY "Users can delete their own comments" ON public.arena_feed_comments FOR DELETE TO authenticated USING ((auth.uid() = user_id));
CREATE POLICY "Feed likes visible unless blocked" ON public.arena_feed_likes FOR SELECT TO authenticated USING (((user_id = auth.uid()) OR (NOT (EXISTS ( SELECT 1 FROM user_blocks b WHERE (((b.blocker_id = auth.uid()) AND (b.blocked_id = arena_feed_likes.user_id)) OR ((b.blocker_id = arena_feed_likes.user_id) AND (b.blocked_id = auth.uid()))))))));
CREATE POLICY "Users can like as themselves" ON public.arena_feed_likes FOR INSERT TO authenticated WITH CHECK ((auth.uid() = user_id));
CREATE POLICY "Users can remove their own likes" ON public.arena_feed_likes FOR DELETE TO authenticated USING ((auth.uid() = user_id));
CREATE POLICY "Feed posts visible unless blocked" ON public.arena_feed_posts FOR SELECT TO authenticated USING (((user_id = auth.uid()) OR (NOT (EXISTS ( SELECT 1 FROM user_blocks b WHERE (((b.blocker_id = auth.uid()) AND (b.blocked_id = arena_feed_posts.user_id)) OR ((b.blocker_id = arena_feed_posts.user_id) AND (b.blocked_id = auth.uid()))))))));
CREATE POLICY "Users can create their own feed posts" ON public.arena_feed_posts FOR INSERT TO authenticated WITH CHECK ((auth.uid() = user_id));
CREATE POLICY "Users can delete their own feed posts" ON public.arena_feed_posts FOR DELETE TO authenticated USING ((auth.uid() = user_id));
CREATE POLICY "Users can update their own feed posts" ON public.arena_feed_posts FOR UPDATE TO authenticated USING ((auth.uid() = user_id)) WITH CHECK ((auth.uid() = user_id));
CREATE POLICY "Users can create their own mission claims" ON public.arena_mission_claims FOR INSERT TO authenticated WITH CHECK ((auth.uid() = user_id));
CREATE POLICY "Users can view their own mission claims" ON public.arena_mission_claims FOR SELECT TO authenticated USING ((auth.uid() = user_id));
CREATE POLICY "Started seasons visible" ON public.arena_seasons FOR SELECT TO anon, authenticated USING (((starts_at <= now()) OR is_staff_viewer()));
CREATE POLICY "Users can view their own set rewards" ON public.arena_set_rewards FOR SELECT TO public USING ((auth.uid() = user_id));
CREATE POLICY "Cosmetics self read" ON public.arena_user_cosmetics FOR SELECT TO authenticated USING ((auth.uid() = user_id));
CREATE POLICY "Cosmetics self update" ON public.arena_user_cosmetics FOR UPDATE TO authenticated USING ((auth.uid() = user_id)) WITH CHECK ((auth.uid() = user_id));
