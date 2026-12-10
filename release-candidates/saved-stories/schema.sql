-- Saved Stories and Story Collections (owner brief Dec 9 2026). Additive only: two columns with defaults,
-- two new functions, one replaced helper and two re-stated read rules. No row is changed or removed.
--  * stories.keep_in_archive: the member's "keep in my private archive" choice (on by default, as today).
--  * story_highlights.hidden: a hidden collection is the owner's only; its stories stop counting as saved to
--    the profile, so they follow the normal 24-hour rule for everyone else.
--  * The audience chosen when the story was posted is never widened: every read still passes can_view_story.
ALTER TABLE public.stories ADD COLUMN IF NOT EXISTS keep_in_archive boolean NOT NULL DEFAULT true;
ALTER TABLE public.story_highlights ADD COLUMN IF NOT EXISTS hidden boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.story_is_highlighted(_story_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.story_highlight_items i JOIN public.story_highlights h ON h.id = i.highlight_id
                 WHERE i.story_id = _story_id AND NOT h.hidden)
$$;

CREATE OR REPLACE FUNCTION public.story_highlight_shown(_highlight_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.story_highlights h WHERE h.id = _highlight_id AND (h.user_id = auth.uid() OR NOT h.hidden))
$$;
REVOKE ALL ON FUNCTION public.story_highlight_shown(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.story_highlight_shown(uuid) TO anon, authenticated;

DROP POLICY IF EXISTS "Highlights readable" ON public.story_highlights;
CREATE POLICY "Highlights readable" ON public.story_highlights FOR SELECT
  USING (user_id = auth.uid() OR (NOT hidden AND public.story_highlight_has_visible_item(id)));

DROP POLICY IF EXISTS "Highlight items readable" ON public.story_highlight_items;
CREATE POLICY "Highlight items readable" ON public.story_highlight_items FOR SELECT
  USING (public.story_highlight_shown(highlight_id) AND EXISTS (SELECT 1 FROM public.stories s
    WHERE s.id = story_highlight_items.story_id AND s.deleted_at IS NULL AND public.can_view_story(s.user_id, s.visibility, auth.uid())));

-- The member changes the archive choice on their own story, before or after it expires. Nothing else changes.
CREATE OR REPLACE FUNCTION public.set_story_archive(_story_id uuid, _keep boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NULL OR _keep IS NULL THEN RAISE EXCEPTION 'Sign in required' USING ERRCODE = '42501'; END IF;
  UPDATE public.stories SET keep_in_archive = _keep WHERE id = _story_id AND user_id = auth.uid() AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Story not found'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.set_story_archive(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_story_archive(uuid, boolean) TO authenticated;
