DROP POLICY IF EXISTS "Review photos public read" ON storage.objects;
DROP POLICY IF EXISTS "Public read order-snapshots" ON storage.objects;
DROP POLICY IF EXISTS "Public read for vault-images" ON storage.objects;
DROP POLICY IF EXISTS "Listing images are publicly viewable" ON storage.objects;
DROP POLICY IF EXISTS "Tutorial videos are publicly readable" ON storage.objects;
DROP POLICY IF EXISTS "show-banners public read" ON storage.objects;
DROP POLICY IF EXISTS "tutorials_public_read" ON storage.objects;
CREATE POLICY "Uploaders read own public-bucket files" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id IN ('review-photos','order-snapshots','vault-images','listing-images','tutorial-videos','show-banners','tutorials')
         AND owner_id = (auth.uid())::text);

DROP POLICY IF EXISTS "Feed posts are viewable by authenticated users" ON public.arena_feed_posts;
CREATE POLICY "Feed posts visible unless blocked" ON public.arena_feed_posts
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR NOT EXISTS (
    SELECT 1 FROM public.user_blocks b
    WHERE (b.blocker_id = auth.uid() AND b.blocked_id = arena_feed_posts.user_id)
       OR (b.blocker_id = arena_feed_posts.user_id AND b.blocked_id = auth.uid())));
DROP POLICY IF EXISTS "Feed comments are viewable by authenticated users" ON public.arena_feed_comments;
CREATE POLICY "Feed comments visible unless blocked" ON public.arena_feed_comments
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR NOT EXISTS (
    SELECT 1 FROM public.user_blocks b
    WHERE (b.blocker_id = auth.uid() AND b.blocked_id = arena_feed_comments.user_id)
       OR (b.blocker_id = arena_feed_comments.user_id AND b.blocked_id = auth.uid())));
DROP POLICY IF EXISTS "Feed likes are viewable by authenticated users" ON public.arena_feed_likes;
CREATE POLICY "Feed likes visible unless blocked" ON public.arena_feed_likes
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR NOT EXISTS (
    SELECT 1 FROM public.user_blocks b
    WHERE (b.blocker_id = auth.uid() AND b.blocked_id = arena_feed_likes.user_id)
       OR (b.blocker_id = arena_feed_likes.user_id AND b.blocked_id = auth.uid())));