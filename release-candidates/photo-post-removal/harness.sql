-- Throwaway database only: the four profile-post tables shaped like the live ones (columns, cascades and
-- owner rules copied Dec 10 2026), with invented members and posts.
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth; GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
CREATE TABLE public.personal_social_posts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, caption text NOT NULL, audience text NOT NULL DEFAULT 'only_me',
  allow_comments boolean NOT NULL DEFAULT true, pinned boolean NOT NULL DEFAULT false, collectible_id uuid, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.personal_social_media (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, post_id uuid REFERENCES personal_social_posts(id) ON DELETE CASCADE,
  object_path text NOT NULL, kind text NOT NULL, slot text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.personal_social_comments (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), post_id uuid NOT NULL REFERENCES personal_social_posts(id) ON DELETE CASCADE, user_id uuid NOT NULL,
  content text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), parent_comment_id uuid);
CREATE TABLE public.personal_social_reactions (post_id uuid NOT NULL REFERENCES personal_social_posts(id) ON DELETE CASCADE, user_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (post_id, user_id));
ALTER TABLE public.personal_social_posts ENABLE ROW LEVEL SECURITY; ALTER TABLE public.personal_social_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.personal_social_comments ENABLE ROW LEVEL SECURITY; ALTER TABLE public.personal_social_reactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Candidate story owner read" ON public.personal_social_posts FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY "Candidate story owner delete" ON public.personal_social_posts FOR DELETE TO authenticated USING (user_id = auth.uid());
CREATE POLICY "Candidate media owner read" ON public.personal_social_media FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE TABLE public.t_results (n serial PRIMARY KEY, name text, ok boolean);
-- Runs one statement as a role and member, and records whether its single text result (or 'ERROR') is the expected one.
CREATE FUNCTION public.t(_name text, _role text, _uid text, _sql text, _expect text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE got text;
BEGIN
  BEGIN
    PERFORM set_config('request.jwt.claim.sub', coalesce(_uid, ''), true);
    EXECUTE format('set local role %I', _role);
    EXECUTE _sql INTO got;
    RESET ROLE;
  EXCEPTION WHEN OTHERS THEN RESET ROLE; got := 'ERROR ' || SQLSTATE;
  END;
  INSERT INTO public.t_results(name, ok) VALUES (_name || ' -> ' || coalesce(got, 'null'), got IS NOT DISTINCT FROM _expect);
END $$;

-- A = author, B = another member.
INSERT INTO personal_social_posts (id, user_id, caption, audience, pinned, created_at) VALUES
 ('00000000-0000-0000-0000-00000000a001', '00000000-0000-0000-0000-0000000000a1', 'Logo', 'public', true, '2026-12-09 10:00+00'),
 ('00000000-0000-0000-0000-00000000a002', '00000000-0000-0000-0000-0000000000a1', 'Words only', 'followers', false, '2026-12-09 11:00+00'),
 ('00000000-0000-0000-0000-00000000a003', '00000000-0000-0000-0000-0000000000a1', 'Stays', 'public', false, '2026-12-09 12:00+00'),
 ('00000000-0000-0000-0000-00000000b001', '00000000-0000-0000-0000-0000000000b1', 'B post', 'public', false, '2026-12-09 12:00+00');
INSERT INTO personal_social_media (user_id, post_id, object_path, kind, slot, created_at) VALUES
 ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-00000000a001', 'a1/p/one.jpg', 'image', 'post', '2026-12-09 10:00:01+00'),
 ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-00000000a001', 'a1/p/two.jpg', 'image', 'post', '2026-12-09 10:00:02+00'),
 ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-00000000a003', 'a1/p/keep.jpg', 'image', 'post', '2026-12-09 12:00:01+00'),
 ('00000000-0000-0000-0000-0000000000a1', NULL, 'a1/avatar.jpg', 'image', 'avatar', '2026-12-01 10:00+00');
INSERT INTO personal_social_comments (post_id, user_id, content) VALUES
 ('00000000-0000-0000-0000-00000000a001', '00000000-0000-0000-0000-0000000000b1', 'Nice logo'),
 ('00000000-0000-0000-0000-00000000a003', '00000000-0000-0000-0000-0000000000b1', 'Other post');
INSERT INTO personal_social_reactions (post_id, user_id) VALUES
 ('00000000-0000-0000-0000-00000000a001', '00000000-0000-0000-0000-0000000000b1'), ('00000000-0000-0000-0000-00000000a001', '00000000-0000-0000-0000-0000000000a1');
