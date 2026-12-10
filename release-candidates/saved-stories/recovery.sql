-- Switch-off that keeps every record: both columns and their values stay; the read rules and the helper go back
-- to what they were before, and the archive action is removed. Hidden collections become visible again, so
-- unhide or empty them first if that matters (the app shows the owner which ones are hidden).
DROP FUNCTION IF EXISTS public.set_story_archive(uuid, boolean);
CREATE OR REPLACE FUNCTION public.story_is_highlighted(_story_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.story_highlight_items WHERE story_id = _story_id)
$$;
DROP POLICY IF EXISTS "Highlights readable" ON public.story_highlights;
CREATE POLICY "Highlights readable" ON public.story_highlights FOR SELECT
  USING (user_id = auth.uid() OR public.story_highlight_has_visible_item(id));
DROP POLICY IF EXISTS "Highlight items readable" ON public.story_highlight_items;
CREATE POLICY "Highlight items readable" ON public.story_highlight_items FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.stories s WHERE s.id = story_highlight_items.story_id AND s.deleted_at IS NULL AND public.can_view_story(s.user_id, s.visibility, auth.uid())));
DROP FUNCTION IF EXISTS public.story_highlight_shown(uuid);
