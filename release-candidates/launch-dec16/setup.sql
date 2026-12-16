-- Stand-ins for what the structure snapshot does not carry, written as they are live today.
CREATE TABLE IF NOT EXISTS public.member_synced_state (user_id uuid NOT NULL, kind text NOT NULL, payload jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (user_id, kind),
  CONSTRAINT member_synced_state_kind CHECK (kind = ANY (ARRAY['home_layout'::text, 'nav_layout'::text, 'saved_collections'::text, 'recent_searches'::text, 'activity'::text, 'appearance'::text])),
  CONSTRAINT member_synced_state_shape CHECK (jsonb_typeof(payload) = ANY (ARRAY['object'::text, 'array'::text])));
REVOKE ALL ON public.member_synced_state FROM anon; GRANT SELECT, INSERT, UPDATE, DELETE ON public.member_synced_state TO authenticated;
ALTER TABLE public.member_synced_state ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read their own synced state" ON public.member_synced_state FOR SELECT USING (user_id = auth.uid());
CREATE POLICY "Members create their own synced state" ON public.member_synced_state FOR INSERT WITH CHECK (user_id = auth.uid());
CREATE POLICY "Members change their own synced state" ON public.member_synced_state FOR UPDATE USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
ALTER TABLE public.personal_social_identities ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Candidate identity owner read" ON public.personal_social_identities FOR SELECT USING (user_id = auth.uid());
CREATE POLICY "Candidate identity owner edit" ON public.personal_social_identities FOR UPDATE USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
SET session_replication_role = replica;
INSERT INTO auth.users (id, email) VALUES ('aaaaaaaa-0000-4000-8000-0000000000aa','host@x.test'),('bbbbbbbb-0000-4000-8000-0000000000bb','bob@x.test'),('cccccccc-0000-4000-8000-0000000000cc','cat@x.test'),('dddddddd-0000-4000-8000-0000000000dd','dan@x.test'),('eeeeeeee-0000-4000-8000-0000000000ee','eve@x.test');
INSERT INTO public.profiles (id, username) VALUES ('aaaaaaaa-0000-4000-8000-0000000000aa','host'),('bbbbbbbb-0000-4000-8000-0000000000bb','bob'),('cccccccc-0000-4000-8000-0000000000cc','cat'),('dddddddd-0000-4000-8000-0000000000dd','dan'),('eeeeeeee-0000-4000-8000-0000000000ee','eve');
INSERT INTO public.live_streams (id, seller_id, title, status, current_bid, ends_at, round_number, mode, stream_type) VALUES
  ('50000000-0000-4000-8000-000000000001','aaaaaaaa-0000-4000-8000-0000000000aa','Browser show','live',10, now() + interval '1 hour', 1, 'auction', 'auction'),
  ('50000000-0000-4000-8000-000000000002','dddddddd-0000-4000-8000-0000000000dd','Encoder show','live',10, now() + interval '1 hour', 1, 'auction', 'auction'),
  ('50000000-0000-4000-8000-000000000003','eeeeeeee-0000-4000-8000-0000000000ee','Older show nobody reports for','live',10, now() + interval '1 hour', 1, 'auction', 'auction');
INSERT INTO public.live_bids (id, stream_id, bidder_id, bidder_username, amount, round_number) VALUES ('51000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','bbbbbbbb-0000-4000-8000-0000000000bb','bob',10,1);
UPDATE public.live_streams SET current_bidder_id='bbbbbbbb-0000-4000-8000-0000000000bb' WHERE id='50000000-0000-4000-8000-000000000001';
INSERT INTO public.personal_social_identities (user_id, username, display_name, bio) VALUES ('bbbbbbbb-0000-4000-8000-0000000000bb','bob','Bob','hello');
INSERT INTO public.member_synced_state (user_id, kind, payload) VALUES ('bbbbbbbb-0000-4000-8000-0000000000bb','home_layout','{"a":1}');
SET session_replication_role = DEFAULT;
