CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT COALESCE(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif((nullif(current_setting('request.jwt.claims', true), '')::jsonb)->>'sub', ''),
    nullif(current_setting('test.uid', true), '')
  )::uuid
$$;
GRANT USAGE ON SCHEMA auth TO anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon,authenticated,service_role;

CREATE TABLE public.profiles(
  id uuid PRIMARY KEY, username text, shipping_cap numeric, full_name text,
  address_line1 text, address_city text, address_state text, address_zip text, address_country text,
  bid_restricted_until timestamptz
);
CREATE TABLE public.user_roles(user_id uuid, role text);
CREATE TABLE public.stream_cohost_participants(stream_id uuid, user_id uuid);
CREATE TABLE public.live_bid_blocks(stream_id uuid, user_id uuid);
CREATE TABLE public.live_streams(
  id uuid PRIMARY KEY, seller_id uuid NOT NULL, status text, mode text, stream_type text,
  title text, description text, is_active boolean DEFAULT true, created_at timestamptz DEFAULT now(),
  started_at timestamptz, ended_at timestamptz, ends_at timestamptz,
  current_bid numeric DEFAULT 10, current_bidder_id uuid, current_item text,
  winner_id uuid, winner_username text, winning_bid numeric, round_number integer DEFAULT 0,
  starting_bid numeric DEFAULT 10, min_bid_increment numeric DEFAULT 1,
  shipping_price numeric DEFAULT 0, shipping_method text, item_image_url text, item_description text,
  current_condition text, thumbnail_url text,
  cf_playback_hls text, cf_video_uid text, cf_whip_url text,
  cf_live_input_id text, cf_rtmps_url text, cf_stream_key text,
  break_mode text, quick_start_enabled boolean DEFAULT false,
  default_timer_sec integer DEFAULT 30, default_starting_bid numeric DEFAULT 10,
  chat_slow_mode_sec integer DEFAULT 0, sudden_death_enabled boolean DEFAULT false,
  sudden_death_max_triggers integer DEFAULT 3, sudden_death_seconds_added integer DEFAULT 5,
  sudden_death_active boolean DEFAULT false, snipe_extends integer DEFAULT 0,
  quantity integer, auction_reveal_mode text, snipe_price numeric,
  quick_start_remaining integer DEFAULT 0, pinned_card jsonb,
  last_activity_at timestamptz, last_activity_type text,
  is_demo boolean DEFAULT false
);
CREATE TABLE public.live_stream_credentials(stream_id uuid PRIMARY KEY, cf_whip_url text);
CREATE TABLE public.live_bids(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), stream_id uuid, bidder_id uuid,
  bidder_username text, amount numeric, round_number integer,
  was_anti_snipe boolean DEFAULT false, was_sudden_death boolean DEFAULT false,
  created_at timestamptz DEFAULT now(),
  UNIQUE(stream_id, bidder_id, amount, round_number)
);
CREATE TABLE public.orders(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), stream_id uuid, buyer_id uuid, seller_id uuid,
  title text, description text, amount numeric, shipping_amount numeric, item_image_url text,
  condition text, status text, payment_status text,
  ship_name text, ship_address text, ship_city text, ship_state text, ship_zip text, ship_country text,
  created_at timestamptz DEFAULT now(), UNIQUE(stream_id, buyer_id)
);
CREATE TABLE public.receipts(stream_id uuid, buyer_id uuid, seller_id uuid, item_name text, item_image_url text, amount numeric);
CREATE TABLE public.notifications(user_id uuid, sender_id uuid, type text, body text, link text);
CREATE TABLE public.direct_messages(sender_id uuid, sender_username text, recipient_id uuid, content text);
CREATE TABLE public.stream_payment_events(
  stream_id uuid, seller_id uuid, buyer_id uuid, buyer_username text, order_id uuid,
  event_type text, amount numeric, item_label text, message text
);
CREATE TABLE public.audit_logs(actor_id uuid, actor_username text, action text, target_type text, target_id uuid, meta jsonb);

CREATE FUNCTION public.has_role(_uid uuid, _role text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=_uid AND role=_role)
$$;
CREATE FUNCTION public.is_bid_restricted(_uid uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS(SELECT 1 FROM public.profiles WHERE id=_uid AND bid_restricted_until > now())
$$;
CREATE FUNCTION public.is_bid_blocked(_stream uuid, _uid uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS(SELECT 1 FROM public.live_bid_blocks WHERE stream_id=_stream AND user_id=_uid)
$$;

-- Placeholder replaced by the coordinated WHIP candidate before its column drop.
CREATE FUNCTION public.live_streams_restrict_bidder_update() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN RETURN NEW; END $$;
CREATE TRIGGER restrict_bidder_update BEFORE UPDATE ON public.live_streams
FOR EACH ROW EXECUTE FUNCTION public.live_streams_restrict_bidder_update();

ALTER TABLE public.live_streams ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_stream_select ON public.live_streams FOR SELECT USING(true);
CREATE POLICY "Owner updates stream" ON public.live_streams FOR UPDATE
USING(auth.uid()=seller_id) WITH CHECK(auth.uid()=seller_id);
-- One isolated row exercises the trigger as a non-owner; every other stream retains owner-only RLS.
CREATE POLICY fixture_trigger_row_only ON public.live_streams FOR UPDATE
USING(id='dddddddd-dddd-4ddd-8ddd-dddddddddddd') WITH CHECK(id='dddddddd-dddd-4ddd-8ddd-dddddddddddd');
GRANT SELECT ON public.live_streams TO anon, authenticated, service_role;
GRANT UPDATE ON public.live_streams TO authenticated;
GRANT SELECT ON public.profiles TO authenticated;

INSERT INTO public.profiles(id,username,full_name,address_country) VALUES
('11111111-1111-4111-8111-111111111111','seller','Seller','US'),
('22222222-2222-4222-8222-222222222222','buyer','Buyer','US'),
('33333333-3333-4333-8333-333333333333','buyer2','Buyer Two','US'),
('44444444-4444-4444-8444-444444444444','outsider','Outsider','US'),
('55555555-5555-4555-8555-555555555555','blocked','Blocked','US'),
('66666666-6666-4666-8666-666666666666','restricted','Restricted','US'),
('77777777-7777-4777-8777-777777777777','admin','Admin','US');
INSERT INTO public.user_roles VALUES('77777777-7777-4777-8777-777777777777','admin');
INSERT INTO public.profiles(id,bid_restricted_until) SELECT id,now()+interval '1 day' FROM public.profiles WHERE id='66666666-6666-4666-8666-666666666666' ON CONFLICT(id) DO UPDATE SET bid_restricted_until=EXCLUDED.bid_restricted_until;
INSERT INTO public.live_streams(id,seller_id,status,mode,stream_type,title,current_item,ends_at,snipe_price) VALUES
('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111','live','auction','auction','Auction','Card',now()+interval '60 seconds',100),
('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','11111111-1111-4111-8111-111111111111','live','show_off','auction','Flex mode','Social',now()-interval '1 minute',100),
('cccccccc-cccc-4ccc-8ccc-cccccccccccc','11111111-1111-4111-8111-111111111111','live','auction','show_off','Flex type','Social',now()-interval '1 minute',100),
('dddddddd-dddd-4ddd-8ddd-dddddddddddd','11111111-1111-4111-8111-111111111111','live','auction','auction','Trigger test','Card',now()+interval '60 seconds',100);
INSERT INTO public.stream_cohost_participants VALUES
('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','44444444-4444-4444-8444-444444444444'),
('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','44444444-4444-4444-8444-444444444444');
INSERT INTO public.live_bid_blocks VALUES('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','55555555-5555-4555-8555-555555555555');
