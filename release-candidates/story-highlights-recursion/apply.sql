-- Story Highlights: the highlight read rule looked up highlight items, whose owner rule looked up highlights again,
-- so Postgres stopped every highlight read with "infinite recursion" (HTTP 500 on every profile).
-- Fix: the visible-item check runs in a fixed-owner helper that reads items without re-entering their rules.
-- Who can see what is unchanged: the owner sees all their highlights; others see a highlight only when it holds
-- at least one non-deleted story that can_view_story allows for them.
BEGIN;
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
COMMIT;
