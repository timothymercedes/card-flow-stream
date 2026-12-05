-- Restores the exact live rule from Dec 5 2026 (which loops) and removes the helper.
BEGIN;
DROP POLICY IF EXISTS "Highlights readable" ON public.story_highlights;
CREATE POLICY "Highlights readable" ON public.story_highlights FOR SELECT USING ((user_id = auth.uid()) OR (EXISTS ( SELECT 1
   FROM (story_highlight_items i JOIN stories s ON ((s.id = i.story_id)))
  WHERE ((i.highlight_id = story_highlights.id) AND (s.deleted_at IS NULL) AND can_view_story(s.user_id, s.visibility, auth.uid())))));
DROP FUNCTION IF EXISTS public.story_highlight_has_visible_item(uuid);
COMMIT;
