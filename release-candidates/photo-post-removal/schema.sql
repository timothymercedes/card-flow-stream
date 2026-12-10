-- Deleting a profile post keeps a staff-only copy.
-- Adds one table and one function. Changes no existing table, rule or function, and is safe to run twice.
-- The copy can be read only by the server (the Owner/Admin Content Archive); members and visitors get nothing.
CREATE TABLE IF NOT EXISTS public.personal_social_removed_posts (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  caption text NOT NULL,
  audience text NOT NULL,
  allow_comments boolean NOT NULL,
  pinned boolean NOT NULL,
  collectible_id uuid,
  created_at timestamptz NOT NULL,
  media jsonb NOT NULL DEFAULT '[]'::jsonb,
  comments jsonb NOT NULL DEFAULT '[]'::jsonb,
  reaction_count integer NOT NULL DEFAULT 0,
  removed_at timestamptz NOT NULL DEFAULT now(),
  removed_by uuid NOT NULL
);
COMMENT ON TABLE public.personal_social_removed_posts IS 'Staff-only copies of profile posts their authors deleted. Written only by remove_personal_post.';
CREATE INDEX IF NOT EXISTS personal_social_removed_posts_removed_at_idx ON public.personal_social_removed_posts (removed_at DESC);
CREATE INDEX IF NOT EXISTS personal_social_removed_posts_user_idx ON public.personal_social_removed_posts (user_id, removed_at DESC);
ALTER TABLE public.personal_social_removed_posts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.personal_social_removed_posts FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.personal_social_removed_posts TO service_role;

-- Copies the post, its photo list, its comments and its like count, then deletes the post, all in one step.
-- _media maps a photo's current storage path to the staff-only path the server copied it to.
CREATE OR REPLACE FUNCTION public.remove_personal_post(_post_id uuid, _user_id uuid, _media jsonb DEFAULT '{}'::jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE p public.personal_social_posts%ROWTYPE;
BEGIN
  SELECT * INTO p FROM public.personal_social_posts WHERE id = _post_id AND user_id = _user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO public.personal_social_removed_posts (id, user_id, caption, audience, allow_comments, pinned, collectible_id, created_at, media, comments, reaction_count, removed_by)
  VALUES (p.id, p.user_id, p.caption, p.audience, p.allow_comments, p.pinned, p.collectible_id, p.created_at,
    coalesce((SELECT jsonb_agg(jsonb_build_object('object_path', coalesce(_media ->> m.object_path, m.object_path), 'original_path', m.object_path, 'kind', m.kind, 'slot', m.slot, 'created_at', m.created_at) ORDER BY m.created_at, m.id)
      FROM public.personal_social_media m WHERE m.post_id = p.id), '[]'::jsonb),
    coalesce((SELECT jsonb_agg(jsonb_build_object('id', c.id, 'user_id', c.user_id, 'content', c.content, 'created_at', c.created_at, 'parent_comment_id', c.parent_comment_id) ORDER BY c.created_at, c.id)
      FROM public.personal_social_comments c WHERE c.post_id = p.id), '[]'::jsonb),
    (SELECT count(*)::int FROM public.personal_social_reactions r WHERE r.post_id = p.id),
    _user_id);
  DELETE FROM public.personal_social_posts WHERE id = p.id;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.remove_personal_post(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.remove_personal_post(uuid, uuid, jsonb) TO service_role;
