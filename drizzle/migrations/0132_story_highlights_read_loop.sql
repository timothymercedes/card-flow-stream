CREATE OR REPLACE FUNCTION public.story_highlight_has_visible_item(_highlight_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.story_highlight_items i JOIN public.stories s ON s.id = i.story_id
    WHERE i.highlight_id = _highlight_id AND s.deleted_at IS NULL AND public.can_view_story(s.user_id, s.visibility, auth.uid())
  )
$$;
REVOKE ALL ON FUNCTION public.story_highlight_has_visible_item(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.story_highlight_has_visible_item(uuid) TO anon, authenticated;
DROP POLICY IF EXISTS "Highlights readable" ON public.story_highlights;
CREATE POLICY "Highlights readable" ON public.story_highlights FOR SELECT
  USING (user_id = auth.uid() OR public.story_highlight_has_visible_item(id));