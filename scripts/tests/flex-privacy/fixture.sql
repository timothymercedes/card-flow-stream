CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT COALESCE(
  nullif(current_setting('request.jwt.claim.sub',true),''),
  nullif((nullif(current_setting('request.jwt.claims',true),'')::jsonb)->>'sub',''),
  nullif(current_setting('test.uid',true),'')
)::uuid $$;
GRANT USAGE ON SCHEMA auth TO anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon,authenticated,service_role;
CREATE TYPE public.app_role AS ENUM ('admin','moderator','user','owner','support');
CREATE TABLE public.user_roles(user_id uuid, role public.app_role);
CREATE FUNCTION public.has_role(_user_id uuid,_role public.app_role) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=_user_id AND role=_role)
$$;
CREATE TABLE public.live_streams(
  id uuid PRIMARY KEY, seller_id uuid NOT NULL, title text, is_private boolean NOT NULL DEFAULT false,
  status text NOT NULL, is_active boolean NOT NULL DEFAULT false
);
CREATE TABLE public.stream_collab_invites(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), stream_id uuid, invitee_id uuid, status text
);
CREATE TABLE public.stream_collab_participants(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), stream_id uuid NOT NULL, user_id uuid NOT NULL,
  username text NOT NULL, avatar_url text, is_muted boolean NOT NULL DEFAULT false,
  joined_at timestamptz NOT NULL DEFAULT now(), UNIQUE(stream_id,user_id)
);
CREATE TABLE public.stream_cohost_tracks(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), stream_id uuid NOT NULL REFERENCES public.live_streams(id) ON DELETE CASCADE,
  user_id uuid NOT NULL, username text NOT NULL, avatar_url text, session_id text NOT NULL,
  audio_track_name text, video_track_name text, is_audio_enabled boolean NOT NULL DEFAULT true,
  is_video_enabled boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(stream_id,user_id)
);
CREATE TABLE public.live_stream_credentials(
  stream_id uuid PRIMARY KEY REFERENCES public.live_streams(id) ON DELETE CASCADE,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.live_streams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stream_collab_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stream_cohost_tracks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_stream_credentials ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Streams public columns readable" ON public.live_streams FOR SELECT USING(true);
CREATE POLICY "Participants viewable by all" ON public.stream_collab_participants FOR SELECT USING(true);
CREATE POLICY "Public can read cohost tracks" ON public.stream_cohost_tracks FOR SELECT USING(true);
CREATE POLICY "Host manages participants insert" ON public.stream_collab_participants FOR INSERT TO authenticated WITH CHECK (
  auth.uid()=user_id OR EXISTS(SELECT 1 FROM public.live_streams ls WHERE ls.id=stream_id AND ls.seller_id=auth.uid())
);
CREATE POLICY "Users can update their own cohost track" ON public.stream_cohost_tracks FOR UPDATE TO authenticated USING(auth.uid()=user_id);
CREATE POLICY "Host manages participants update" ON public.stream_collab_participants FOR UPDATE TO authenticated USING (
  EXISTS(SELECT 1 FROM public.live_streams ls WHERE ls.id=stream_id AND ls.seller_id=auth.uid())
);
CREATE POLICY "Host or self removes participant" ON public.stream_collab_participants FOR DELETE TO authenticated USING (
  auth.uid()=user_id OR EXISTS(SELECT 1 FROM public.live_streams ls WHERE ls.id=stream_id AND ls.seller_id=auth.uid())
);
CREATE POLICY "Users can insert their own cohost track" ON public.stream_cohost_tracks FOR INSERT TO authenticated WITH CHECK (
  auth.uid()=user_id AND (
    EXISTS(SELECT 1 FROM public.live_streams ls WHERE ls.id=stream_id AND ls.seller_id=auth.uid())
    OR EXISTS(SELECT 1 FROM public.stream_collab_participants p WHERE p.stream_id=stream_cohost_tracks.stream_id AND p.user_id=auth.uid())
  )
);
CREATE POLICY "Users or host can delete cohost track" ON public.stream_cohost_tracks FOR DELETE TO authenticated USING (
  auth.uid()=user_id OR EXISTS(SELECT 1 FROM public.live_streams ls WHERE ls.id=stream_id AND ls.seller_id=auth.uid())
);
CREATE POLICY "Owner reads own stream credentials" ON public.live_stream_credentials FOR SELECT TO authenticated USING (
  EXISTS(SELECT 1 FROM public.live_streams ls WHERE ls.id=stream_id AND ls.seller_id=auth.uid())
);
GRANT SELECT ON public.live_streams,public.stream_collab_participants,public.stream_cohost_tracks TO anon,authenticated,service_role;
GRANT INSERT,UPDATE,DELETE ON public.stream_collab_participants,public.stream_cohost_tracks TO authenticated,service_role;
GRANT SELECT ON public.live_stream_credentials TO authenticated,service_role;
GRANT ALL ON public.live_stream_credentials TO service_role;
INSERT INTO public.live_streams VALUES
('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111','Public Flex',false,'live',true),
('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','11111111-1111-4111-8111-111111111111','Private Flex',true,'live',true);
INSERT INTO public.stream_collab_invites(stream_id,invitee_id,status) VALUES
('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','33333333-3333-4333-8333-333333333333','pending');
INSERT INTO public.stream_collab_participants(stream_id,user_id,username,avatar_url) VALUES
('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','44444444-4444-4444-8444-444444444444','accepted','public-avatar'),
('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','44444444-4444-4444-8444-444444444444','accepted','private-avatar'),
('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','66666666-6666-4666-8666-666666666666','removed','removed-avatar');
INSERT INTO public.stream_cohost_tracks(stream_id,user_id,username,session_id,audio_track_name,video_track_name) VALUES
('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','44444444-4444-4444-8444-444444444444','accepted','public-session','public-audio','public-video'),
('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','44444444-4444-4444-8444-444444444444','accepted','private-session','private-audio','private-video'),
('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','66666666-6666-4666-8666-666666666666','removed','removed-session','removed-audio','removed-video');
INSERT INTO public.live_stream_credentials(stream_id) VALUES
('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
INSERT INTO public.user_roles VALUES
('77777777-7777-4777-8777-777777777777','admin'),
('88888888-8888-4888-8888-888888888888','owner');
