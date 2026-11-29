-- security_0084: replace always-true read rules with real visibility rules,
-- block-aware public lookups, and signed-in-only admin/game function access.

-- 0) Block check usable from read rules (anon callers are never blocked).
GRANT EXECUTE ON FUNCTION public.social_users_unblocked(uuid) TO anon, authenticated, service_role;
CREATE INDEX IF NOT EXISTS user_blocks_blocked_blocker_idx ON public.user_blocks (blocked_id, blocker_id);

-- 1) Staff-only reference/catalog tables (app reads them through server code only).
DROP POLICY IF EXISTS "card_identities readable by all" ON public.card_identities;
CREATE POLICY "Staff read card identities" ON public.card_identities FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner'));
DROP POLICY IF EXISTS "card_images readable by all" ON public.card_images;
CREATE POLICY "Staff or uploader read card images" ON public.card_images FOR SELECT TO authenticated
  USING (uploaded_by = auth.uid() OR public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner'));
DROP POLICY IF EXISTS "price cache readable" ON public.card_price_cache;
CREATE POLICY "Staff read price cache" ON public.card_price_cache FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner'));
DROP POLICY IF EXISTS "Price history readable by authenticated" ON public.card_price_history;
CREATE POLICY "Staff read price history" ON public.card_price_history FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner'));
DROP POLICY IF EXISTS "Card sets are viewable by everyone" ON public.card_sets;
CREATE POLICY "Staff read card sets" ON public.card_sets FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner'));
DROP POLICY IF EXISTS "pokemon_cards readable to all" ON public.pokemon_cards;
DROP POLICY IF EXISTS "price_observations readable by all" ON public.price_observations;
CREATE POLICY "Staff read price observations" ON public.price_observations FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner'));
DROP POLICY IF EXISTS "sold_comps readable by all" ON public.sold_comps;
CREATE POLICY "Staff or parties read sold comps" ON public.sold_comps FOR SELECT TO authenticated
  USING (auth.uid() IN (buyer_user_id, seller_user_id) OR public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner'));
DROP POLICY IF EXISTS "tcg_prices public read" ON public.tcg_prices;
CREATE POLICY "Staff read tcg prices" ON public.tcg_prices FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner'));
DROP POLICY IF EXISTS "Communities are viewable by everyone" ON public.communities;
CREATE POLICY "Staff read communities" ON public.communities FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner'));
DROP POLICY IF EXISTS "Seasons are viewable by everyone" ON public.arena_seasons;
CREATE POLICY "Started seasons visible" ON public.arena_seasons FOR SELECT TO anon, authenticated
  USING (starts_at <= now() OR public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner'));
DROP POLICY IF EXISTS "providers_public_read" ON public.insurance_providers;
CREATE POLICY "Active providers visible" ON public.insurance_providers FOR SELECT TO anon, authenticated
  USING (is_active OR public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner'));
DROP POLICY IF EXISTS "crate rewards public read" ON public.crate_rewards;
CREATE POLICY "Active crate rewards visible" ON public.crate_rewards FOR SELECT TO anon, authenticated
  USING (is_active OR public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner'));
DROP POLICY IF EXISTS "quests public read" ON public.daily_quests;
CREATE POLICY "Active quests visible" ON public.daily_quests FOR SELECT TO anon, authenticated
  USING (is_active OR public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner'));
DROP POLICY IF EXISTS "achievements public read" ON public.achievements;
CREATE POLICY "Non-secret or unlocked achievements visible" ON public.achievements FOR SELECT TO anon, authenticated
  USING (NOT is_secret
    OR EXISTS (SELECT 1 FROM public.user_achievements ua WHERE ua.achievement_id = achievements.id AND ua.user_id = auth.uid())
    OR public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner'));
DROP POLICY IF EXISTS "Challenges are viewable by everyone" ON public.community_challenges;
CREATE POLICY "Active or own challenges visible" ON public.community_challenges FOR SELECT TO anon, authenticated
  USING (is_active OR created_by = auth.uid() OR public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner'));
DROP POLICY IF EXISTS "Creator tiers are viewable" ON public.creator_stream_tiers;
CREATE POLICY "Hosts read creator tiers" ON public.creator_stream_tiers FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.live_streams ls WHERE ls.seller_id = auth.uid()));
DROP POLICY IF EXISTS "Trade ratings public read" ON public.trade_ratings;
CREATE POLICY "Trade parties read ratings" ON public.trade_ratings FOR SELECT TO authenticated
  USING (auth.uid() IN (rater_id, ratee_id) OR public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner'));
REVOKE SELECT ON public.card_identities, public.card_images, public.card_price_cache, public.card_sets,
  public.pokemon_cards, public.price_observations, public.sold_comps, public.tcg_prices,
  public.communities, public.creator_stream_tiers, public.trade_ratings FROM anon;

-- 2) Member content and live activity: visible unless the viewer and author block each other.
DROP POLICY IF EXISTS "Posts are viewable by everyone" ON public.community_posts;
CREATE POLICY "Posts visible unless blocked" ON public.community_posts FOR SELECT TO anon, authenticated
  USING (public.social_users_unblocked(user_id));
DROP POLICY IF EXISTS "Comments are viewable by everyone" ON public.community_comments;
CREATE POLICY "Comments visible unless blocked" ON public.community_comments FOR SELECT TO anon, authenticated
  USING (public.social_users_unblocked(user_id));
DROP POLICY IF EXISTS "Story reactions viewable by all" ON public.story_reactions;
CREATE POLICY "Story reactions follow story privacy" ON public.story_reactions FOR SELECT TO anon, authenticated
  USING (public.social_users_unblocked(user_id)
    AND EXISTS (SELECT 1 FROM public.stories s WHERE s.id = story_reactions.story_id));
DROP POLICY IF EXISTS "Reviews viewable by all" ON public.seller_reviews;
CREATE POLICY "Reviews visible unless blocked" ON public.seller_reviews FOR SELECT TO anon, authenticated
  USING (public.social_users_unblocked(buyer_id) AND public.social_users_unblocked(seller_id));
DROP POLICY IF EXISTS "responses readable by all" ON public.review_responses;
CREATE POLICY "Review responses visible unless blocked" ON public.review_responses FOR SELECT TO anon, authenticated
  USING (public.social_users_unblocked(author_id));
DROP POLICY IF EXISTS "AI hype viewable by all" ON public.ai_hype_posts;
CREATE POLICY "Hype posts visible unless blocked" ON public.ai_hype_posts FOR SELECT TO anon, authenticated
  USING (public.social_users_unblocked(created_by));
DROP POLICY IF EXISTS "Arena badges viewable by all" ON public.arena_badges;
CREATE POLICY "Arena badges visible unless blocked" ON public.arena_badges FOR SELECT TO anon, authenticated
  USING (public.social_users_unblocked(user_id));
DROP POLICY IF EXISTS "Streams public columns readable" ON public.live_streams;
CREATE POLICY "Streams visible unless blocked" ON public.live_streams FOR SELECT TO anon, authenticated
  USING (public.social_users_unblocked(seller_id));
DROP POLICY IF EXISTS "Shows viewable by all" ON public.scheduled_shows;
CREATE POLICY "Shows visible unless blocked" ON public.scheduled_shows FOR SELECT TO anon, authenticated
  USING (public.social_users_unblocked(seller_id));
DROP POLICY IF EXISTS "Giveaways viewable by all" ON public.giveaways;
CREATE POLICY "Giveaways visible unless blocked" ON public.giveaways FOR SELECT TO anon, authenticated
  USING (public.social_users_unblocked(seller_id));
DROP POLICY IF EXISTS "Bids viewable by all" ON public.listing_bids;
CREATE POLICY "Listing bids visible unless blocked" ON public.listing_bids FOR SELECT TO anon, authenticated
  USING (public.social_users_unblocked(user_id));
DROP POLICY IF EXISTS "live_bids_select_anyone" ON public.live_bids;
CREATE POLICY "Live bids visible unless blocked" ON public.live_bids FOR SELECT TO anon, authenticated
  USING (public.social_users_unblocked(bidder_id));
DROP POLICY IF EXISTS "prebids viewable by anyone" ON public.prebids;
CREATE POLICY "Prebids visible unless blocked" ON public.prebids FOR SELECT TO anon, authenticated
  USING (public.social_users_unblocked(bidder_id));
DROP POLICY IF EXISTS "Break slots viewable by all" ON public.break_slots;
CREATE POLICY "Break slots visible unless blocked" ON public.break_slots FOR SELECT TO anon, authenticated
  USING (public.social_users_unblocked(buyer_id));
DROP POLICY IF EXISTS "Actions viewable by all" ON public.stream_chat_actions;
CREATE POLICY "Chat actions visible unless blocked" ON public.stream_chat_actions FOR SELECT TO anon, authenticated
  USING (public.social_users_unblocked(target_user_id));
DROP POLICY IF EXISTS "Public can read cohost tracks" ON public.stream_cohost_tracks;
CREATE POLICY "Cohost tracks visible unless blocked" ON public.stream_cohost_tracks FOR SELECT TO anon, authenticated
  USING (public.social_users_unblocked(user_id));
DROP POLICY IF EXISTS "Participants viewable by all" ON public.stream_collab_participants;
CREATE POLICY "Participants visible unless blocked" ON public.stream_collab_participants FOR SELECT TO anon, authenticated
  USING (public.social_users_unblocked(user_id));
DROP POLICY IF EXISTS "Anyone can read recent reactions" ON public.stream_reactions;
CREATE POLICY "Stream reactions visible unless blocked" ON public.stream_reactions FOR SELECT TO anon, authenticated
  USING (public.social_users_unblocked(user_id));
DROP POLICY IF EXISTS "Shoutouts viewable by all" ON public.stream_shoutouts;
CREATE POLICY "Shoutouts visible unless blocked" ON public.stream_shoutouts FOR SELECT TO anon, authenticated
  USING (public.social_users_unblocked(buyer_id));
DROP POLICY IF EXISTS "Stage layouts viewable by all" ON public.live_stage_layouts;
CREATE POLICY "Stage layouts follow stream visibility" ON public.live_stage_layouts FOR SELECT TO anon, authenticated
  USING (EXISTS (SELECT 1 FROM public.live_streams ls WHERE ls.id = live_stage_layouts.stream_id));
DROP POLICY IF EXISTS "Slots viewable by all" ON public.wheel_slots;
CREATE POLICY "Wheel slots follow wheel visibility" ON public.wheel_slots FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.spin_wheels w WHERE w.id = wheel_slots.wheel_id));

-- 3) Profile lookups: block-aware; guests only find sellers.
CREATE OR REPLACE FUNCTION public.search_public_profiles(_query text, _limit integer DEFAULT 10)
 RETURNS TABLE(id uuid, username text, avatar_url text, is_seller boolean, seller_status text)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  WITH q AS (SELECT replace(replace(replace(btrim(coalesce(_query,'')), '\', '\\'), '%', '\%'), '_', '\_') AS v)
  SELECT p.id, p.username, p.avatar_url, p.is_seller, p.seller_status
  FROM public.profiles p, q
  WHERE length(q.v) >= 1 AND p.username ILIKE '%' || q.v || '%'
    AND (auth.uid() IS NOT NULL OR p.is_seller IS TRUE)
    AND public.social_users_unblocked(p.id)
  LIMIT GREATEST(1, LEAST(_limit, 25))
$function$;

CREATE OR REPLACE FUNCTION public.search_users(_query text, _limit integer DEFAULT 25)
 RETURNS TABLE(id uuid, username text, avatar_url text, shop_name text, full_name text, is_seller boolean, seller_status text, live_verified boolean, follower_count bigint)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  WITH q AS (SELECT replace(replace(replace(btrim(coalesce(_query,'')), '\', '\\'), '%', '\%'), '_', '\_') AS v)
  SELECT p.id, p.username, p.avatar_url, p.shop_name, NULL::text,
         p.is_seller, p.seller_status, p.live_verified,
         COALESCE((SELECT count(*) FROM public.follows f WHERE f.followee_id = p.id), 0)
  FROM public.profiles p, q
  WHERE length(q.v) >= 2
    AND (p.username ILIKE '%' || q.v || '%' OR p.shop_name ILIKE '%' || q.v || '%')
    AND (auth.uid() IS NOT NULL OR p.is_seller IS TRUE)
    AND public.social_users_unblocked(p.id)
  ORDER BY
    CASE WHEN p.username ILIKE q.v || '%' THEN 0
         WHEN p.shop_name ILIKE q.v || '%' THEN 1
         ELSE 2 END,
    p.username
  LIMIT GREATEST(1, LEAST(coalesce(_limit, 25), 25))
$function$;

CREATE OR REPLACE FUNCTION public.suggested_users(_limit integer DEFAULT 12)
 RETURNS TABLE(id uuid, username text, avatar_url text, shop_name text, seller_status text, live_verified boolean, mutual_count bigint)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  WITH me AS (SELECT auth.uid() AS uid),
  my_follows AS (SELECT followee_id FROM public.follows, me WHERE follower_id = me.uid),
  candidates AS (
    SELECT f.followee_id AS suggested_id, count(*) AS mutual_count
    FROM public.follows f
    WHERE f.follower_id IN (SELECT followee_id FROM my_follows)
      AND f.followee_id <> (SELECT uid FROM me)
      AND f.followee_id NOT IN (SELECT followee_id FROM my_follows)
    GROUP BY f.followee_id
  )
  SELECT p.id, p.username, p.avatar_url, p.shop_name, p.seller_status, p.live_verified, c.mutual_count
  FROM candidates c JOIN public.profiles p ON p.id = c.suggested_id
  WHERE auth.uid() IS NOT NULL AND public.social_users_unblocked(p.id)
  ORDER BY c.mutual_count DESC, p.created_at DESC
  LIMIT GREATEST(1, LEAST(_limit, 50))
$function$;

CREATE OR REPLACE FUNCTION public.trending_sellers(_limit integer DEFAULT 12)
 RETURNS TABLE(id uuid, username text, avatar_url text, shop_name text, seller_status text, live_verified boolean, follower_count bigint, recent_sales bigint)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT p.id, p.username, p.avatar_url, p.shop_name, p.seller_status, p.live_verified,
    COALESCE((SELECT count(*) FROM public.follows f WHERE f.followee_id = p.id), 0) AS follower_count,
    COALESCE((SELECT count(*) FROM public.orders o WHERE o.seller_id = p.id AND o.payment_status='paid' AND o.created_at > now() - interval '30 days'), 0) AS recent_sales
  FROM public.profiles p
  WHERE p.seller_status = 'approved' AND public.social_users_unblocked(p.id)
  ORDER BY recent_sales DESC, follower_count DESC, p.created_at DESC
  LIMIT GREATEST(1, LEAST(_limit, 50))
$function$;

CREATE OR REPLACE FUNCTION public.list_followers(_user uuid)
 RETURNS TABLE(id uuid, username text, avatar_url text, seller_status text)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT p.id, p.username, p.avatar_url, p.seller_status
  FROM public.follows f JOIN public.profiles p ON p.id = f.follower_id
  WHERE f.followee_id = _user
    AND public.social_users_unblocked(_user)
    AND public.social_users_unblocked(p.id)
    AND (auth.uid() = _user OR public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner')
         OR COALESCE((SELECT show_followers_list FROM public.profiles WHERE id = _user), true))
  ORDER BY f.created_at DESC
$function$;

CREATE OR REPLACE FUNCTION public.list_following(_user uuid)
 RETURNS TABLE(id uuid, username text, avatar_url text, seller_status text)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT p.id, p.username, p.avatar_url, p.seller_status
  FROM public.follows f JOIN public.profiles p ON p.id = f.followee_id
  WHERE f.follower_id = _user
    AND public.social_users_unblocked(_user)
    AND public.social_users_unblocked(p.id)
    AND (auth.uid() = _user OR public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner')
         OR COALESCE((SELECT show_following_list FROM public.profiles WHERE id = _user), true))
  ORDER BY f.created_at DESC
$function$;

CREATE OR REPLACE FUNCTION public.public_profile_by_username(_username text)
 RETURNS TABLE(id uuid, username text, avatar_url text, public_id text, is_seller boolean, seller_status text, buyer_verified boolean, phone_verified boolean, created_at timestamp with time zone, shop_name text, bio text, banner_url text, accent_color text, social_links jsonb, featured_listing_ids uuid[])
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT id, username, avatar_url, public_id, is_seller, seller_status,
         buyer_verified, NULL::boolean, created_at,
         shop_name, bio, banner_url, accent_color, social_links, featured_listing_ids
  FROM public.profiles
  WHERE length(btrim(coalesce(_username,''))) > 0 AND lower(username) = lower(btrim(_username))
    AND public.social_users_unblocked(id)
  LIMIT 1
$function$;

CREATE OR REPLACE FUNCTION public.get_seller_recent_reviews(_seller_id uuid, _limit integer DEFAULT 20)
 RETURNS TABLE(id uuid, buyer_id uuid, buyer_username text, rating integer, shipping_rating integer, communication_rating integer, accuracy_rating integer, comment text, photo_urls text[], created_at timestamp with time zone, verified_purchase boolean, verified_live_auction boolean, seller_response jsonb, buyer_response jsonb)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT r.id, r.buyer_id, r.buyer_username, r.rating, r.shipping_rating, r.communication_rating, r.accuracy_rating,
    r.comment, r.photo_urls, r.created_at, r.verified_purchase, r.verified_live_auction,
    (SELECT to_jsonb(rr) FROM public.review_responses rr WHERE rr.review_id=r.id AND rr.author_role='seller' LIMIT 1),
    (SELECT to_jsonb(rr) FROM public.review_responses rr WHERE rr.review_id=r.id AND rr.author_role='buyer' LIMIT 1)
  FROM public.seller_reviews r
  WHERE r.seller_id=_seller_id AND public.social_users_unblocked(r.buyer_id)
  ORDER BY r.created_at DESC LIMIT GREATEST(1, LEAST(_limit, 200));
$function$;

-- 4) Signed-in only: admin, finance, performance and game-reward functions.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname IN (
      'admin_list_platform_revenue','admin_personal_sales_summary','admin_revenue_summary',
      'admin_run_financial_reconciliation','admin_shipping_margin','compute_platform_available',
      'perf_slow_routes','perf_summary','claim_daily_login','bump_combo_streak','open_daily_crate','suggested_users')
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', r.sig);
  END LOOP;
END $$;