-- Throwaway database only. Tables carry the live columns these steps read or write (names, types and defaults
-- as read from the live database Dec 11 2026); members and rows are invented.
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth; GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
CREATE TABLE public.follows (follower_id uuid, followee_id uuid);
CREATE TABLE public.notification_preferences (user_id uuid PRIMARY KEY, push_enabled boolean NOT NULL DEFAULT true, inapp_enabled boolean NOT NULL DEFAULT true, email_enabled boolean NOT NULL DEFAULT true,
  cat_live boolean NOT NULL DEFAULT true, cat_bids boolean NOT NULL DEFAULT true, cat_orders boolean NOT NULL DEFAULT true, cat_social boolean NOT NULL DEFAULT true, cat_seller boolean NOT NULL DEFAULT true, cat_system boolean NOT NULL DEFAULT true,
  quiet_start time, quiet_end time, timezone text NOT NULL DEFAULT 'UTC');
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, type text NOT NULL, body text NOT NULL, link text, read boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(), sender_id uuid);
CREATE TABLE public.listings (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, title text NOT NULL, price numeric, buy_now_price numeric, current_bid numeric, starting_bid numeric,
  is_auction boolean NOT NULL DEFAULT false, auction_status text NOT NULL DEFAULT 'active', visibility text NOT NULL DEFAULT 'public', expires_at timestamptz NOT NULL DEFAULT now() + interval '30 days',
  closed_at timestamptz, accepts_trades boolean NOT NULL DEFAULT false, auction_ends_at timestamptz, quantity integer DEFAULT 1, sold_count integer DEFAULT 0, is_demo boolean NOT NULL DEFAULT false, tcg_number text, tcg_set text);
CREATE TABLE public.listing_favorites (user_id uuid NOT NULL, listing_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (user_id, listing_id));
CREATE TABLE public.wishlist_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, name text NOT NULL, set_name text, tcg_number text, max_price numeric, notify_sale boolean NOT NULL DEFAULT true);
CREATE TABLE public.saved_searches (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, query text NOT NULL DEFAULT '', department text NOT NULL DEFAULT 'all', max_price numeric, alerts_enabled boolean NOT NULL DEFAULT true, last_alerted_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.listing_favorites ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Read own saved listings" ON public.listing_favorites FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Trusted favorite handlers only" ON public.listing_favorites USING (CURRENT_USER = 'service_role'::name) WITH CHECK (CURRENT_USER = 'service_role'::name);
GRANT SELECT ON public.listing_favorites TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.listings TO authenticated; GRANT SELECT ON public.notifications TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
\ir live-functions.sql
CREATE TRIGGER trg_notifications_validate BEFORE INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION notifications_validate_insert();
CREATE TRIGGER listings_saved_search_alerts AFTER INSERT ON public.listings FOR EACH ROW EXECUTE FUNCTION notify_saved_search_matches();
CREATE TRIGGER trg_match_wishlist_listing AFTER INSERT ON public.listings FOR EACH ROW EXECUTE FUNCTION match_wishlist_on_listing();

-- Members: S seller, T second seller, W wishlist member, Q saved-search member, H hearted with alerts,
-- M hearted but notices switched off in Notification settings, N hearted, will switch this item's alerts off.
INSERT INTO notification_preferences (user_id, inapp_enabled) VALUES
 ('00000000-0000-0000-0000-0000000000a1', true), ('00000000-0000-0000-0000-0000000000a2', true), ('00000000-0000-0000-0000-0000000000b1', true),
 ('00000000-0000-0000-0000-0000000000c1', true), ('00000000-0000-0000-0000-0000000000d1', true), ('00000000-0000-0000-0000-0000000000e1', false), ('00000000-0000-0000-0000-0000000000f1', true);
INSERT INTO listings (id, seller_id, title, price, quantity, sold_count, visibility, is_auction, buy_now_price, current_bid) VALUES
 ('00000000-0000-0000-0000-000000001001','00000000-0000-0000-0000-0000000000a1','Blue Eyes first edition',20,1,0,'public',false,null,null),
 ('00000000-0000-0000-0000-000000001002','00000000-0000-0000-0000-0000000000a1','Sold out sneakers',80,2,2,'public',false,null,null),
 ('00000000-0000-0000-0000-000000001003','00000000-0000-0000-0000-0000000000a1','Private item',50,1,0,'private',false,null,null),
 ('00000000-0000-0000-0000-000000001004','00000000-0000-0000-0000-0000000000a1','Auction with Buy Now',null,1,0,'public',true,100,40),
 ('00000000-0000-0000-0000-000000001005','00000000-0000-0000-0000-0000000000a2','Busy seller item',30,1,0,'public',false,null,null);
INSERT INTO listing_favorites (user_id, listing_id) SELECT u::uuid, l::uuid FROM
 (VALUES ('00000000-0000-0000-0000-0000000000d1'),('00000000-0000-0000-0000-0000000000e1'),('00000000-0000-0000-0000-0000000000f1'),('00000000-0000-0000-0000-0000000000a1')) m(u),
 (VALUES ('00000000-0000-0000-0000-000000001001'),('00000000-0000-0000-0000-000000001002'),('00000000-0000-0000-0000-000000001003'),('00000000-0000-0000-0000-000000001004')) x(l);
INSERT INTO listing_favorites (user_id, listing_id) VALUES ('00000000-0000-0000-0000-0000000000d1','00000000-0000-0000-0000-000000001005');
INSERT INTO wishlist_items (user_id, name) VALUES ('00000000-0000-0000-0000-0000000000b1','Charizard');
INSERT INTO saved_searches (user_id, query, max_price) VALUES ('00000000-0000-0000-0000-0000000000c1','pikachu',100);
-- The busy seller already sent 60 notices this hour (the live limit for one sender).
INSERT INTO notifications (user_id, type, body, sender_id) SELECT '00000000-0000-0000-0000-0000000000b1','system','earlier notice','00000000-0000-0000-0000-0000000000a2' FROM generate_series(1,60);
ALTER TABLE public.notifications DISABLE TRIGGER trg_notifications_validate;
UPDATE notifications SET sender_id = '00000000-0000-0000-0000-0000000000a2';
ALTER TABLE public.notifications ENABLE TRIGGER trg_notifications_validate;

CREATE TABLE public.t_results(n serial, name text, ok boolean); GRANT ALL ON public.t_results, public.t_results_n_seq TO anon, authenticated, service_role;
CREATE FUNCTION public.t(_name text, _uid text, _sql text, _expect text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE got text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', CASE WHEN _uid IS NULL OR _uid = 'service' THEN '' ELSE _uid END, true);
  EXECUTE format('SET LOCAL ROLE %I', CASE WHEN _uid IS NULL THEN 'anon' WHEN _uid = 'service' THEN 'service_role' ELSE 'authenticated' END);
  BEGIN EXECUTE _sql INTO got; got := coalesce(got, 'null'); EXCEPTION WHEN OTHERS THEN got := 'ERROR: ' || SQLERRM; END;
  RESET ROLE;
  INSERT INTO public.t_results(name, ok) VALUES (_name || ' -> ' || left(got, 110), got LIKE _expect);
END $f$;
-- Notices a member received since the rehearsal began (the 60 seeded ones are older rows for member W).
CREATE FUNCTION public.t_got(_user uuid) RETURNS text LANGUAGE sql AS $$
  SELECT count(*) || coalesce(' | ' || string_agg(type || ': ' || body || ' ' || link, ' | ' ORDER BY created_at, body), '') FROM notifications WHERE user_id = _user AND body <> 'earlier notice' $$;
