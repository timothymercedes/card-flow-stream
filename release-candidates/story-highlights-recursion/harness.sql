-- Throwaway database only: live-shaped story/highlight tables and the live policies copied Dec 5 2026.
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth; GRANT USAGE ON SCHEMA public, auth TO anon, authenticated;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;
CREATE TABLE public.stories (id uuid PRIMARY KEY, user_id uuid NOT NULL, visibility text NOT NULL, deleted_at timestamptz);
CREATE TABLE public.story_highlights (id uuid PRIMARY KEY, user_id uuid NOT NULL, title text, cover_story_id uuid, position int DEFAULT 0);
CREATE TABLE public.story_highlight_items (highlight_id uuid REFERENCES story_highlights(id) ON DELETE CASCADE, story_id uuid REFERENCES stories(id), position int DEFAULT 0, added_at timestamptz DEFAULT now(), PRIMARY KEY (highlight_id, story_id));
-- Stand-in for the live can_view_story (SECURITY DEFINER): public stories for all, the owner for everything.
CREATE FUNCTION public.can_view_story(_story_owner uuid, _visibility text, _viewer uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
  AS $$ SELECT _visibility = 'public' OR _story_owner = _viewer $$;
GRANT EXECUTE ON FUNCTION public.can_view_story(uuid, text, uuid) TO anon, authenticated;
ALTER TABLE public.stories ENABLE ROW LEVEL SECURITY; ALTER TABLE public.story_highlights ENABLE ROW LEVEL SECURITY; ALTER TABLE public.story_highlight_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Stories readable" ON public.stories FOR SELECT USING (deleted_at IS NULL AND can_view_story(user_id, visibility, auth.uid()));
CREATE POLICY "Owners manage highlights" ON public.story_highlights TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY "Highlight items readable" ON public.story_highlight_items FOR SELECT USING (EXISTS (SELECT 1 FROM stories s WHERE s.id = story_highlight_items.story_id AND s.deleted_at IS NULL AND can_view_story(s.user_id, s.visibility, auth.uid())));
CREATE POLICY "Owners manage highlight items" ON public.story_highlight_items TO authenticated
  USING (EXISTS (SELECT 1 FROM story_highlights h WHERE h.id = story_highlight_items.highlight_id AND h.user_id = auth.uid()))
  WITH CHECK ((EXISTS (SELECT 1 FROM story_highlights h WHERE h.id = story_highlight_items.highlight_id AND h.user_id = auth.uid())) AND (EXISTS (SELECT 1 FROM stories s WHERE s.id = story_highlight_items.story_id AND s.user_id = auth.uid() AND s.deleted_at IS NULL)));
GRANT SELECT ON public.stories, public.story_highlights, public.story_highlight_items TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.story_highlights, public.story_highlight_items TO authenticated;
-- Owner A: highlight "Public" (public story), highlight "Secret" (only a private story). Owner B owns nothing.
INSERT INTO stories VALUES ('00000000-0000-0000-0000-00000000a001','00000000-0000-0000-0000-0000000000a1','public',null),
  ('00000000-0000-0000-0000-00000000a002','00000000-0000-0000-0000-0000000000a1','close_friends',null),
  ('00000000-0000-0000-0000-00000000a003','00000000-0000-0000-0000-0000000000a1','public',now());
INSERT INTO story_highlights VALUES ('00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-0000000000a1','Public',null,0)
ON CONFLICT DO NOTHING;
INSERT INTO story_highlights VALUES ('00000000-0000-0000-0000-0000000000f2','00000000-0000-0000-0000-0000000000a1','Secret',null,1),
  ('00000000-0000-0000-0000-0000000000f3','00000000-0000-0000-0000-0000000000a1','Deleted only',null,2);
INSERT INTO story_highlight_items (highlight_id, story_id) VALUES ('00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-00000000a001'),
  ('00000000-0000-0000-0000-0000000000f2','00000000-0000-0000-0000-00000000a002'), ('00000000-0000-0000-0000-0000000000f3','00000000-0000-0000-0000-00000000a003');
CREATE FUNCTION as_user(_id uuid) RETURNS void LANGUAGE plpgsql AS $$ BEGIN PERFORM set_config('request.jwt.claim.sub', coalesce(_id::text,''), false); PERFORM set_config('role', CASE WHEN _id IS NULL THEN 'anon' ELSE 'authenticated' END, false); END $$;
CREATE FUNCTION expect(_cond boolean, _label text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF _cond IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: %', _label; END IF; RAISE NOTICE 'PASS: %', _label; END $$;
GRANT EXECUTE ON FUNCTION as_user(uuid), expect(boolean,text) TO PUBLIC;
