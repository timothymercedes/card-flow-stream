-- Throwaway database only: story tables shaped like the live ones, with the live read rules and helpers
-- (copied Dec 10 2026), then invented members and stories.
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth; GRANT USAGE ON SCHEMA public, auth TO anon, authenticated;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_setting('role', true) $$;
GRANT EXECUTE ON FUNCTION auth.uid(), auth.role() TO anon, authenticated;
CREATE TABLE public.follows (follower_id uuid, followee_id uuid);
CREATE TABLE public.story_close_friends (owner_id uuid, friend_id uuid);
CREATE TABLE public.stories (id uuid PRIMARY KEY, user_id uuid NOT NULL, visibility text NOT NULL, expires_at timestamptz NOT NULL DEFAULT now() + interval '24 hours',
  deleted_at timestamptz, deleted_by text, deletion_reason text, previous_visibility text, retain_until timestamptz, moderation_status text DEFAULT 'approved');
CREATE TABLE public.story_highlights (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, title text, cover_story_id uuid, position int DEFAULT 0, created_at timestamptz DEFAULT now());
CREATE TABLE public.story_highlight_items (highlight_id uuid REFERENCES story_highlights(id) ON DELETE CASCADE, story_id uuid REFERENCES stories(id), position int DEFAULT 0, added_at timestamptz DEFAULT now(), PRIMARY KEY (highlight_id, story_id));
CREATE FUNCTION public.can_view_story(_story_owner uuid, _visibility text, _viewer uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT CASE WHEN _viewer = _story_owner THEN true WHEN _visibility = 'public' THEN true
    WHEN _visibility = 'followers' THEN EXISTS (SELECT 1 FROM public.follows WHERE follower_id = _viewer AND followee_id = _story_owner)
    WHEN _visibility = 'close_friends' THEN EXISTS (SELECT 1 FROM public.story_close_friends WHERE owner_id = _story_owner AND friend_id = _viewer)
    ELSE false END $$;
CREATE FUNCTION public.story_is_highlighted(_story_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.story_highlight_items WHERE story_id = _story_id)
$$;
CREATE FUNCTION public.story_highlight_has_visible_item(_highlight_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.story_highlight_items i JOIN public.stories s ON s.id = i.story_id
    WHERE i.highlight_id = _highlight_id AND s.deleted_at IS NULL AND public.can_view_story(s.user_id, s.visibility, auth.uid())) $$;
CREATE FUNCTION public.guard_social_soft_delete() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF current_setting('app.soft_delete', true) = 'on' OR auth.role() = 'service_role' THEN RETURN NEW; END IF;
  IF OLD.deleted_at IS NOT NULL THEN RAISE EXCEPTION 'Deleted content cannot be changed'; END IF;
  IF NEW.deleted_at IS DISTINCT FROM OLD.deleted_at OR NEW.retain_until IS DISTINCT FROM OLD.retain_until THEN RAISE EXCEPTION 'Use the delete action to delete content'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER stories_guard_soft_delete BEFORE UPDATE ON public.stories FOR EACH ROW EXECUTE FUNCTION guard_social_soft_delete();
ALTER TABLE public.stories ENABLE ROW LEVEL SECURITY; ALTER TABLE public.story_highlights ENABLE ROW LEVEL SECURITY; ALTER TABLE public.story_highlight_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Highlighted stories visible per privacy" ON public.stories FOR SELECT USING (deleted_at IS NULL AND story_is_highlighted(id) AND can_view_story(user_id, visibility, auth.uid()));
CREATE POLICY "Owners create stories" ON public.stories FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Owners read own story archive" ON public.stories FOR SELECT TO authenticated USING (deleted_at IS NULL AND user_id = auth.uid());
CREATE POLICY "Stories visible per privacy" ON public.stories FOR SELECT USING (deleted_at IS NULL AND expires_at > now() AND can_view_story(user_id, visibility, auth.uid()));
CREATE POLICY "Highlights readable" ON public.story_highlights FOR SELECT USING (user_id = auth.uid() OR story_highlight_has_visible_item(id));
CREATE POLICY "Owners manage highlights" ON public.story_highlights TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY "Highlight items readable" ON public.story_highlight_items FOR SELECT USING (EXISTS (SELECT 1 FROM stories s WHERE s.id = story_highlight_items.story_id AND s.deleted_at IS NULL AND can_view_story(s.user_id, s.visibility, auth.uid())));
CREATE POLICY "Owners manage highlight items" ON public.story_highlight_items TO authenticated
  USING (EXISTS (SELECT 1 FROM story_highlights h WHERE h.id = story_highlight_items.highlight_id AND h.user_id = auth.uid()))
  WITH CHECK ((EXISTS (SELECT 1 FROM story_highlights h WHERE h.id = story_highlight_items.highlight_id AND h.user_id = auth.uid())) AND (EXISTS (SELECT 1 FROM stories s WHERE s.id = story_highlight_items.story_id AND s.user_id = auth.uid() AND s.deleted_at IS NULL)));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.stories, public.story_highlights, public.story_highlight_items TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_view_story(uuid,text,uuid), public.story_is_highlighted(uuid), public.story_highlight_has_visible_item(uuid) TO anon, authenticated;
-- Members: A owner, B follower of A, C close friend of A, D stranger.
INSERT INTO follows VALUES ('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000a1');
INSERT INTO story_close_friends VALUES ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000c1');
-- A's stories, all expired two days ago: 01 public, 02 followers, 03 close friends, 04 public (never saved), 05 public deleted; 06 public still live.
INSERT INTO stories (id, user_id, visibility, expires_at, deleted_at) VALUES
 ('00000000-0000-0000-0000-00000000a001','00000000-0000-0000-0000-0000000000a1','public',now()-interval '2 days',null),
 ('00000000-0000-0000-0000-00000000a002','00000000-0000-0000-0000-0000000000a1','followers',now()-interval '2 days',null),
 ('00000000-0000-0000-0000-00000000a003','00000000-0000-0000-0000-0000000000a1','close_friends',now()-interval '2 days',null),
 ('00000000-0000-0000-0000-00000000a004','00000000-0000-0000-0000-0000000000a1','public',now()-interval '2 days',null),
 ('00000000-0000-0000-0000-00000000a005','00000000-0000-0000-0000-0000000000a1','public',now()-interval '2 days',now()),
 ('00000000-0000-0000-0000-00000000a006','00000000-0000-0000-0000-0000000000a1','public',now()+interval '12 hours',null),
 ('00000000-0000-0000-0000-00000000d001','00000000-0000-0000-0000-0000000000d1','public',now()-interval '2 days',null);
CREATE TABLE public.t_results(n serial, name text, ok boolean); GRANT ALL ON public.t_results, public.t_results_n_seq TO anon, authenticated;
CREATE FUNCTION public.t(_name text, _uid text, _sql text, _expect text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE got text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', coalesce(_uid, ''), true);
  EXECUTE format('SET LOCAL ROLE %I', CASE WHEN _uid IS NULL THEN 'anon' ELSE 'authenticated' END);
  BEGIN EXECUTE _sql INTO got; got := coalesce(got, 'null'); EXCEPTION WHEN OTHERS THEN got := 'ERROR: ' || SQLERRM; END;
  RESET ROLE;
  INSERT INTO public.t_results(name, ok) VALUES (_name || ' -> ' || left(got, 80), got LIKE _expect);
END $f$;
