CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE SCHEMA IF NOT EXISTS private;

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY, username text, shop_name text, is_seller boolean, seller_status text, is_demo boolean DEFAULT false
);
CREATE TABLE public.follows (
  follower_id uuid NOT NULL, followee_id uuid NOT NULL, created_at timestamptz DEFAULT now()
);
CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid);
CREATE TABLE public.member_synced_state (user_id uuid, kind text, payload jsonb);
CREATE TABLE public.vault_cards (id uuid PRIMARY KEY, user_id uuid, visibility text, is_demo boolean, is_sold boolean, accept_trades boolean, collection_only boolean);
CREATE TABLE public.scheduled_shows (id uuid PRIMARY KEY, seller_id uuid, title text, banner_url text, thumbnail_url text, scheduled_for timestamptz);
CREATE TABLE public.store_appearance (seller_id uuid PRIMARY KEY, published_at timestamptz);
CREATE TABLE public.achievements (id uuid PRIMARY KEY, is_secret boolean, category text, slug text);
CREATE TABLE public.user_achievements (id uuid PRIMARY KEY, user_id uuid, achievement_id uuid);
CREATE TABLE public.member_media_history (id uuid PRIMARY KEY, user_id uuid, kind text, bucket text, visibility text);
CREATE TABLE public.personal_social_identities (user_id uuid PRIMARY KEY, audience text);
CREATE TABLE public.listings (
  id uuid PRIMARY KEY, seller_id uuid NOT NULL, title text NOT NULL, image_url text,
  price numeric, buy_now_price numeric, current_bid numeric, starting_bid numeric,
  is_auction boolean DEFAULT false, visibility text DEFAULT 'public', is_demo boolean DEFAULT false,
  closed_at timestamptz, closed_by text, quantity integer DEFAULT 1, sold_count integer DEFAULT 0,
  expires_at timestamptz DEFAULT now() + interval '30 days', auction_status text DEFAULT 'active',
  channel text DEFAULT 'marketplace'
);
CREATE TABLE public.posts (
  id uuid PRIMARY KEY, user_id uuid NOT NULL, activity_kind text, activity_source_id uuid,
  visibility text DEFAULT 'public', moderation_status text DEFAULT 'approved',
  deleted_at timestamptz, created_at timestamptz DEFAULT now()
);
CREATE TABLE public.store_events (
  id uuid PRIMARY KEY, seller_id uuid NOT NULL, kind text NOT NULL, source_id uuid,
  design_version integer, first_publication boolean DEFAULT false, old_price numeric, new_price numeric,
  created_at timestamptz DEFAULT now()
);
CREATE TABLE public.live_streams (
  id uuid PRIMARY KEY, seller_id uuid NOT NULL, title text NOT NULL, thumbnail_url text,
  status text, is_active boolean, is_private boolean DEFAULT false, is_demo boolean DEFAULT false,
  mode text, stream_type text, started_at timestamptz, created_at timestamptz DEFAULT now()
);

CREATE OR REPLACE FUNCTION private.tester_visible(_id uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE OR REPLACE FUNCTION public.store_pair_blocked(_a uuid, _b uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_blocks b WHERE (b.blocker_id=_a AND b.blocked_id=_b) OR (b.blocker_id=_b AND b.blocked_id=_a))
$$;
CREATE OR REPLACE FUNCTION public.community_vault_open(_owner uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE OR REPLACE FUNCTION public.community_activity_preference(_owner uuid, _kind text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE OR REPLACE FUNCTION public.community_listing_public(_row public.listings)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  SELECT _row.visibility='public' AND NOT COALESCE(_row.is_demo,false) AND _row.closed_at IS NULL
    AND _row.expires_at>now() AND COALESCE(_row.quantity,0)>0 AND COALESCE(_row.auction_status,'active')='active'
    AND _row.channel IN ('marketplace','pb_store')
$function$;

-- Seed fixtures: follower + approved seller ("The One Piece Shop")
INSERT INTO public.profiles VALUES
  ('10000000-0000-0000-0000-000000000001', 'follower1', NULL, false, NULL, false),
  ('20000000-0000-0000-0000-000000000001', 'TheOnePieceShop', 'The One Piece Shop', true, 'approved', false);
INSERT INTO public.follows VALUES ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', now());

-- Listings covering every state
INSERT INTO public.listings (id, seller_id, title, image_url, price, visibility, is_demo, closed_at, closed_by, quantity, sold_count, expires_at, auction_status, channel) VALUES
  ('30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Luffy Active', 'https://img/1.jpg', 10, 'public', false, NULL, NULL, 1, 0, now() + interval '10 days', 'active', 'marketplace'),
  ('30000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', 'Jinbe Sold BuyNow', 'https://img/2.jpg', 1, 'public', false, now() - interval '1 hour', 'buy_now', 1, 1, now() + interval '10 days', 'active', 'marketplace'),
  ('30000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000001', 'Dragonite Sold Offer', 'https://img/3.jpg', 5, 'public', false, now() - interval '2 hours', 'offer', 1, 1, now() + interval '10 days', 'active', 'marketplace'),
  ('30000000-0000-0000-0000-000000000004', '20000000-0000-0000-0000-000000000001', 'Dark Dugtrio Reserved', 'https://img/4.jpg', 5, 'public', false, now() - interval '5 minutes', 'offer', 1, 0, now() + interval '10 days', 'active', 'marketplace'),
  ('30000000-0000-0000-0000-000000000005', '20000000-0000-0000-0000-000000000001', 'Private Sold', 'https://img/5.jpg', 5, 'private', false, now() - interval '1 hour', 'buy_now', 1, 1, now() + interval '10 days', 'active', 'marketplace'),
  ('30000000-0000-0000-0000-000000000006', '20000000-0000-0000-0000-000000000001', 'Demo Sold', 'https://img/6.jpg', 5, 'public', true, now() - interval '1 hour', 'buy_now', 1, 1, now() + interval '10 days', 'active', 'marketplace'),
  ('30000000-0000-0000-0000-000000000007', '20000000-0000-0000-0000-000000000001', 'Cancelled Card', 'https://img/7.jpg', 5, 'public', false, now() - interval '1 hour', 'buy_now', 1, 1, now() + interval '10 days', 'cancelled', 'marketplace'),
  ('30000000-0000-0000-0000-000000000008', '20000000-0000-0000-0000-000000000001', 'Expired Unsold', 'https://img/8.jpg', 5, 'public', false, NULL, NULL, 1, 0, now() - interval '1 day', 'active', 'marketplace');

INSERT INTO public.posts (id, user_id, activity_kind, activity_source_id, created_at) VALUES
  ('40000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'merchandise', '30000000-0000-0000-0000-000000000001', now() - interval '1 hour'),
  ('40000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', 'merchandise', '30000000-0000-0000-0000-000000000002', now() - interval '2 hours'),
  ('40000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000001', 'merchandise', '30000000-0000-0000-0000-000000000003', now() - interval '3 hours'),
  ('40000000-0000-0000-0000-000000000004', '20000000-0000-0000-0000-000000000001', 'merchandise', '30000000-0000-0000-0000-000000000004', now() - interval '4 hours'),
  ('40000000-0000-0000-0000-000000000005', '20000000-0000-0000-0000-000000000001', 'merchandise', '30000000-0000-0000-0000-000000000005', now() - interval '5 hours'),
  ('40000000-0000-0000-0000-000000000006', '20000000-0000-0000-0000-000000000001', 'merchandise', '30000000-0000-0000-0000-000000000006', now() - interval '6 hours'),
  ('40000000-0000-0000-0000-000000000007', '20000000-0000-0000-0000-000000000001', 'merchandise', '30000000-0000-0000-0000-000000000007', now() - interval '7 hours'),
  ('40000000-0000-0000-0000-000000000008', '20000000-0000-0000-0000-000000000001', 'merchandise', '30000000-0000-0000-0000-000000000008', now() - interval '8 hours');

-- Price drop on a now-sold listing
INSERT INTO public.store_events (id, seller_id, kind, source_id, old_price, new_price, created_at) VALUES
  ('50000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'price_drop', '30000000-0000-0000-0000-000000000002', 5, 1, now() - interval '90 minutes');

-- Live sale show, public Flex Live room, and private Flex Live room
INSERT INTO public.live_streams (id, seller_id, title, status, is_active, is_private, is_demo, mode, stream_type, started_at) VALUES
  ('60000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'One Piece Rip', 'live', true, false, false, 'sale', 'auction', now() - interval '10 minutes'),
  ('60000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', 'Flex Hangout', 'live', true, false, false, 'show_off', 'show_off', now() - interval '5 minutes'),
  ('60000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000001', 'Private Flex', 'live', true, true, false, 'show_off', 'show_off', now() - interval '5 minutes');