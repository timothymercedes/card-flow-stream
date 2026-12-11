-- Throwaway database only. Tables carry just the live columns this package reads or writes (names and types
-- as read from the live database Dec 11 2026); members and rows are invented.
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth; GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
CREATE TYPE public.app_role AS ENUM ('admin', 'owner', 'moderator', 'user');
CREATE TABLE public.user_roles (user_id uuid, role app_role);
CREATE FUNCTION public.has_role(_user_id uuid, _role app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role) $$;
CREATE TABLE public.profiles (id uuid PRIMARY KEY, username text, avatar_url text, shop_name text, is_seller boolean DEFAULT false, seller_status text, live_verified boolean DEFAULT false, selling_restricted_until timestamptz);
CREATE TABLE public.follows (follower_id uuid, followee_id uuid);
CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid);
CREATE TABLE public.user_suspensions (id uuid DEFAULT gen_random_uuid(), user_id uuid, active boolean DEFAULT true, expires_at timestamptz);
CREATE FUNCTION public.is_user_suspended(_user_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_suspensions WHERE user_id = _user_id AND active = true AND (expires_at IS NULL OR expires_at > now())) $$;
CREATE FUNCTION public.social_users_unblocked(_owner uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$ SELECT _owner=auth.uid() OR NOT EXISTS (SELECT 1 FROM public.user_blocks b WHERE (b.blocker_id=_owner AND b.blocked_id=auth.uid()) OR (b.blocker_id=auth.uid() AND b.blocked_id=_owner)) $function$;
CREATE TABLE public.listings (id uuid PRIMARY KEY, seller_id uuid NOT NULL, title text, visibility text NOT NULL DEFAULT 'public' CHECK (visibility = ANY (ARRAY['public','private','draft'])),
  auction_status text NOT NULL DEFAULT 'active', is_auction boolean NOT NULL DEFAULT false, top_bidder_id uuid, auction_ends_at timestamptz, expires_at timestamptz NOT NULL DEFAULT now() + interval '30 days');
-- Stand-in for the live seller rules on listings: a member under a selling limit cannot put an item on public sale.
CREATE FUNCTION public.t_listing_seller_rule() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.visibility = 'public' AND OLD.visibility <> 'public' AND NEW.title = 'refused by a selling rule' THEN RAISE EXCEPTION 'Seller is not allowed to list this item'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER a0_listings_require_approved_seller BEFORE UPDATE ON public.listings FOR EACH ROW EXECUTE FUNCTION t_listing_seller_rule();
CREATE TABLE public.live_streams (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid, status text);
CREATE TABLE public.orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), buyer_id uuid, seller_id uuid, status text DEFAULT 'pending', paid_at timestamptz, shipped_at timestamptz, delivered_at timestamptz, buyer_received_at timestamptz, total numeric);
CREATE TABLE public.posts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, caption text, deleted_at timestamptz);
CREATE TABLE public.stories (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, deleted_at timestamptz);
ALTER TABLE public.listings ENABLE ROW LEVEL SECURITY; ALTER TABLE public.posts ENABLE ROW LEVEL SECURITY; ALTER TABLE public.stories ENABLE ROW LEVEL SECURITY; ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Published listings and owner reads" ON public.listings FOR SELECT USING ((seller_id = auth.uid()) OR ((visibility = 'public') AND (expires_at > now()) AND (auction_status <> ALL (ARRAY['draft','private','cancelled']))));
CREATE POLICY "Posts readable" ON public.posts FOR SELECT USING (deleted_at IS NULL);
CREATE POLICY "Stories readable" ON public.stories FOR SELECT USING (deleted_at IS NULL);
CREATE POLICY "Order parties read" ON public.orders FOR SELECT TO authenticated USING (buyer_id = auth.uid() OR seller_id = auth.uid());
GRANT SELECT ON public.listings, public.posts, public.stories, public.orders TO anon, authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
\ir live-functions.sql
GRANT EXECUTE ON FUNCTION public.search_public_profiles(text, integer), public.search_users(text, integer), public.social_users_unblocked(uuid), public.has_role(uuid, app_role) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_user_suspended(uuid) TO authenticated, service_role;

-- Members: A seller who deactivates, B ordinary member, C buyer with an order from A, D suspended seller,
-- E seller under a selling limit, F seller with an auction that has a bid, G hosting a live show, H owner,
-- I seller with a paid order not shipped, J high bidder.
INSERT INTO profiles (id, username, shop_name, is_seller, selling_restricted_until) VALUES
 ('00000000-0000-0000-0000-0000000000a1','alice_cards','Alice Cards',true,null),
 ('00000000-0000-0000-0000-0000000000b1','bob',null,false,null),
 ('00000000-0000-0000-0000-0000000000c1','carla',null,false,null),
 ('00000000-0000-0000-0000-0000000000d1','dan_shop','Dan Shop',true,null),
 ('00000000-0000-0000-0000-0000000000e1','eve_shop','Eve Shop',true,now()+interval '7 days'),
 ('00000000-0000-0000-0000-0000000000f1','fred_shop','Fred Shop',true,null),
 ('00000000-0000-0000-0000-000000000001','gina_shop','Gina Shop',true,null),
 ('00000000-0000-0000-0000-000000000002','owner',null,false,null),
 ('00000000-0000-0000-0000-000000000003','ivan_shop','Ivan Shop',true,null),
 ('00000000-0000-0000-0000-000000000004','jo',null,false,null);
INSERT INTO user_roles VALUES ('00000000-0000-0000-0000-000000000002','owner');
INSERT INTO user_suspensions (user_id) VALUES ('00000000-0000-0000-0000-0000000000d1');
INSERT INTO listings (id, seller_id, title, visibility, auction_status, is_auction, top_bidder_id, auction_ends_at) VALUES
 ('00000000-0000-0000-0000-00000000a001','00000000-0000-0000-0000-0000000000a1','A public item 1','public','active',false,null,null),
 ('00000000-0000-0000-0000-00000000a002','00000000-0000-0000-0000-0000000000a1','A public item 2','public','active',false,null,null),
 ('00000000-0000-0000-0000-00000000a003','00000000-0000-0000-0000-0000000000a1','A own private item','private','active',false,null,null),
 ('00000000-0000-0000-0000-00000000a004','00000000-0000-0000-0000-0000000000a1','A auction, no bids','public','active',true,null,now()+interval '1 day'),
 ('00000000-0000-0000-0000-00000000a005','00000000-0000-0000-0000-0000000000a1','A ended auction with a bidder','public','closed',true,'00000000-0000-0000-0000-0000000000b1',now()-interval '1 day'),
 ('00000000-0000-0000-0000-00000000d001','00000000-0000-0000-0000-0000000000d1','D item','public','active',false,null,null),
 ('00000000-0000-0000-0000-00000000e001','00000000-0000-0000-0000-0000000000e1','E item','public','active',false,null,null),
 ('00000000-0000-0000-0000-00000000f001','00000000-0000-0000-0000-0000000000f1','F auction with bid','public','active',true,'00000000-0000-0000-0000-000000000004',now()+interval '1 day'),
 ('00000000-0000-0000-0000-00000000b001','00000000-0000-0000-0000-0000000000b1','refused by a selling rule','public','active',false,null,null);
INSERT INTO live_streams (seller_id, status) VALUES ('00000000-0000-0000-0000-000000000001','live'), ('00000000-0000-0000-0000-0000000000a1','ended');
INSERT INTO orders (id, buyer_id, seller_id, status, paid_at, shipped_at, total) VALUES
 ('00000000-0000-0000-0000-0000000a0001','00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-0000000000a1','pending',now()-interval '3 days',now()-interval '2 days',25),
 ('00000000-0000-0000-0000-0000000a0002','00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000d1','pending',now()-interval '1 day',now()-interval '2 hours',40),
 ('00000000-0000-0000-0000-0000000a0003','00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-000000000003','pending',now()-interval '1 day',null,12),
 ('00000000-0000-0000-0000-0000000a0004','00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-0000000000a1','cancelled',now()-interval '1 day',null,9);
INSERT INTO posts (user_id, caption) VALUES ('00000000-0000-0000-0000-0000000000a1','A post 1'), ('00000000-0000-0000-0000-0000000000a1','A post 2'), ('00000000-0000-0000-0000-0000000000b1','B post');
INSERT INTO stories (user_id) VALUES ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000b1');
INSERT INTO follows VALUES ('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000a1');

CREATE TABLE public.t_results(n serial, name text, ok boolean); GRANT ALL ON public.t_results, public.t_results_n_seq TO anon, authenticated, service_role;
-- _uid: null = visitor, 'service' = the server, otherwise a signed-in member.
CREATE FUNCTION public.t(_name text, _uid text, _sql text, _expect text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE got text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', CASE WHEN _uid IS NULL OR _uid = 'service' THEN '' ELSE _uid END, true);
  EXECUTE format('SET LOCAL ROLE %I', CASE WHEN _uid IS NULL THEN 'anon' WHEN _uid = 'service' THEN 'service_role' ELSE 'authenticated' END);
  BEGIN EXECUTE _sql INTO got; got := coalesce(got, 'null'); EXCEPTION WHEN OTHERS THEN got := 'ERROR: ' || SQLERRM; END;
  RESET ROLE;
  INSERT INTO public.t_results(name, ok) VALUES (_name || ' -> ' || left(got, 90), got LIKE _expect);
END $f$;
-- Everything money- or evidence-related, as one fingerprint: it must never change.
CREATE FUNCTION public.t_records() RETURNS text LANGUAGE sql AS $$
  SELECT md5((SELECT string_agg(o.id::text || o.status || coalesce(o.paid_at::text,'') || coalesce(o.shipped_at::text,'') || o.total::text, '|' ORDER BY o.id) FROM orders o)
    || (SELECT string_agg(p.id::text || p.caption || coalesce(p.deleted_at::text,''), '|' ORDER BY p.id) FROM posts p)
    || (SELECT string_agg(s.id::text, '|' ORDER BY s.id) FROM stories s)
    || (SELECT string_agg(u.user_id::text || u.active::text, '|' ORDER BY u.user_id) FROM user_suspensions u)
    || (SELECT string_agg(l.id::text || l.title || l.auction_status, '|' ORDER BY l.id) FROM listings l)
    || (SELECT string_agg(f.follower_id::text || f.followee_id::text, '|' ORDER BY f.follower_id, f.followee_id) FROM follows f)) $$;
CREATE TABLE public.t_keep(k text PRIMARY KEY, v text); GRANT SELECT ON public.t_keep TO anon, authenticated, service_role;
