-- Current caller-facing Community post policies, recreated only in the throwaway rehearsal.
ALTER TABLE public.posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.post_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.post_reactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Auth users post" ON public.posts FOR INSERT TO public WITH CHECK (auth.uid()=user_id);
CREATE POLICY "Owners update own posts" ON public.posts FOR UPDATE TO public USING (auth.uid()=user_id);
CREATE POLICY "Posts respect audience and moderation" ON public.posts FOR SELECT TO anon,authenticated USING(public.social_post_visible(id));
CREATE POLICY "Comments respect parent access" ON public.post_comments FOR SELECT TO anon,authenticated USING(public.social_post_visible(post_id));
CREATE POLICY "Authorized users comment" ON public.post_comments FOR INSERT TO authenticated WITH CHECK(auth.uid()=user_id AND public.social_post_interactable(post_id,true));
CREATE POLICY "Reactions respect parent access" ON public.post_reactions FOR SELECT TO anon,authenticated USING(public.social_post_visible(post_id));
CREATE POLICY "Authorized users react" ON public.post_reactions FOR INSERT TO authenticated WITH CHECK(auth.uid()=user_id AND public.social_post_interactable(post_id,false));
CREATE POLICY "Authorized users update own reaction" ON public.post_reactions FOR UPDATE TO authenticated USING(auth.uid()=user_id AND public.social_post_interactable(post_id,false)) WITH CHECK(auth.uid()=user_id AND public.social_post_interactable(post_id,false));
-- The structure snapshot omits this live trigger; recreate it so deleted automatic posts prove they never block source/preference changes.
CREATE TRIGGER posts_guard_soft_delete BEFORE UPDATE ON public.posts FOR EACH ROW EXECUTE FUNCTION public.guard_social_soft_delete();
