-- Keep sold public store listings visible (labeled Sold) in Following Stores and Community Feed activity,
-- and show both Live and Flex Live shows from followed stores with an explicit flex flag.

CREATE OR REPLACE FUNCTION public.community_listing_sold(_row public.listings)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  SELECT (COALESCE(_row.quantity,0) - COALESCE(_row.sold_count,0)) <= 0
      OR (_row.closed_at IS NOT NULL AND COALESCE(_row.closed_by,'') <> 'offer')
$function$;
REVOKE ALL ON FUNCTION public.community_listing_sold(public.listings) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.community_listing_feed_visible(_row public.listings)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  SELECT _row.visibility='public'
     AND NOT COALESCE(_row.is_demo,false)
     AND COALESCE(_row.auction_status,'active') NOT IN ('draft','private','cancelled')
     AND _row.channel IN ('marketplace','pb_store')
     AND (public.community_listing_public(_row) OR public.community_listing_sold(_row))
$function$;
REVOKE ALL ON FUNCTION public.community_listing_feed_visible(public.listings) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.community_activity_current(_post public.posts)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF _post.activity_kind IS NULL THEN RETURN true; END IF;
  IF NOT public.community_activity_preference(_post.user_id,_post.activity_kind) THEN RETURN false; END IF;
  CASE _post.activity_kind
    WHEN 'vault_announcement' THEN RETURN public.community_vault_open(_post.user_id) AND EXISTS(SELECT 1 FROM public.vault_cards v WHERE v.user_id=_post.user_id AND v.visibility='public' AND NOT COALESCE(v.is_demo,false) AND NOT COALESCE(v.is_sold,false));
    WHEN 'vault_item' THEN RETURN public.community_vault_open(_post.user_id) AND EXISTS(SELECT 1 FROM public.vault_cards v WHERE v.id=_post.activity_source_id AND v.user_id=_post.user_id AND v.visibility='public' AND NOT COALESCE(v.is_demo,false) AND NOT COALESCE(v.is_sold,false));
    WHEN 'trade' THEN RETURN EXISTS(SELECT 1 FROM public.vault_cards v WHERE v.id=_post.activity_source_id AND v.user_id=_post.user_id AND v.visibility='public' AND v.accept_trades IS TRUE AND v.collection_only IS NOT TRUE AND NOT COALESCE(v.is_demo,false) AND NOT COALESCE(v.is_sold,false));
    WHEN 'show' THEN RETURN EXISTS(SELECT 1 FROM public.scheduled_shows s WHERE s.id=_post.activity_source_id AND s.seller_id=_post.user_id AND s.scheduled_for>now());
    WHEN 'seller' THEN RETURN EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=_post.user_id AND p.is_seller IS TRUE AND p.seller_status='approved' AND NOT COALESCE(p.is_demo,false));
    WHEN 'store_design' THEN RETURN EXISTS(SELECT 1 FROM public.profiles p JOIN public.store_appearance a ON a.seller_id=p.id WHERE p.id=_post.user_id AND p.is_seller IS TRUE AND p.seller_status='approved' AND NOT COALESCE(p.is_demo,false) AND a.published_at IS NOT NULL);
    WHEN 'achievement' THEN RETURN EXISTS(SELECT 1 FROM public.user_achievements u JOIN public.achievements a ON a.id=u.achievement_id WHERE u.id=_post.activity_source_id AND u.user_id=_post.user_id AND NOT COALESCE(a.is_secret,false) AND lower(COALESCE(a.category,''))<>'arena' AND lower(a.slug) NOT LIKE 'arena%');
    WHEN 'merchandise' THEN RETURN EXISTS(SELECT 1 FROM public.listings l WHERE l.id=_post.activity_source_id AND l.seller_id=_post.user_id AND public.community_listing_feed_visible(l));
    -- A picture update is shown only while the picture itself is still public in the member's Photos.
    WHEN 'profile_picture' THEN RETURN EXISTS(SELECT 1 FROM public.member_media_history m WHERE m.id=_post.activity_source_id AND m.user_id=_post.user_id AND m.kind='profile_picture' AND m.bucket='avatars' AND m.visibility='public');
    WHEN 'store_logo', 'store_banner' THEN RETURN EXISTS(SELECT 1 FROM public.member_media_history m WHERE m.id=_post.activity_source_id AND m.user_id=_post.user_id AND m.kind=_post.activity_kind AND m.bucket='listing-images' AND m.visibility='public')
      AND EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=_post.user_id AND p.is_seller IS TRUE AND p.seller_status='approved' AND NOT COALESCE(p.is_demo,false));
    WHEN 'cover_photo' THEN RETURN EXISTS(SELECT 1 FROM public.member_media_history m WHERE m.id=_post.activity_source_id AND m.user_id=_post.user_id AND m.kind='cover_photo' AND m.visibility='public')
      AND EXISTS(SELECT 1 FROM public.personal_social_identities i WHERE i.user_id=_post.user_id AND i.audience='public');
    ELSE RETURN false;
  END CASE;
END $function$;

CREATE OR REPLACE FUNCTION public.following_stores_cards(_me uuid)
 RETURNS TABLE(id text, kind text, seller_id uuid, created_at timestamp with time zone, title text, href text, image text, item_count integer, items jsonb, detail jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH stores AS (
    SELECT p.id, p.username FROM public.follows f JOIN public.profiles p ON p.id = f.followee_id
    WHERE f.follower_id = _me AND p.is_seller IS TRUE AND p.seller_status = 'approved' AND NOT COALESCE(p.is_demo,false)
      AND NOT public.store_pair_blocked(_me, p.id) AND private.tester_visible(p.id)
  ), arrivals AS (
    SELECT s.id AS seller_id, s.username, date_trunc('hour', po.created_at) AS bucket, max(po.created_at) AS created_at, count(*)::int AS n,
      jsonb_agg(jsonb_build_object('id', l.id, 'title', l.title, 'image', l.image_url, 'price', COALESCE(l.price, l.buy_now_price, l.current_bid, l.starting_bid), 'auction', COALESCE(l.is_auction,false), 'sold', public.community_listing_sold(l)) ORDER BY po.created_at DESC) AS items
    FROM public.posts po JOIN stores s ON s.id = po.user_id JOIN public.listings l ON l.id = po.activity_source_id AND l.seller_id = s.id
    WHERE po.activity_kind = 'merchandise' AND po.deleted_at IS NULL AND po.visibility = 'public' AND po.moderation_status = 'approved'
      AND po.created_at > now() - interval '30 days' AND public.community_listing_feed_visible(l) AND public.community_activity_preference(s.id,'merchandise')
    GROUP BY s.id, s.username, date_trunc('hour', po.created_at)
  )
  SELECT 'arrivals:'||a.seller_id||':'||extract(epoch FROM a.bucket)::bigint, 'new_arrivals', a.seller_id, a.created_at,
    CASE WHEN a.n = 1 THEN a.items->0->>'title' ELSE NULL END,
    CASE WHEN a.n = 1 THEN '/market/'||(a.items->0->>'id') ELSE '/seller/'||a.username END,
    a.items->0->>'image', a.n, (SELECT jsonb_agg(e) FROM (SELECT e FROM jsonb_array_elements(a.items) WITH ORDINALITY t(e, o) ORDER BY o LIMIT 6) x), NULL::jsonb
  FROM arrivals a
  UNION ALL
  SELECT 'event:'||e.id, e.kind, e.seller_id, e.created_at, l.title, '/market/'||l.id, l.image_url, 1,
    jsonb_build_array(jsonb_build_object('id', l.id, 'title', l.title, 'image', l.image_url, 'price', l.price, 'auction', false, 'sold', public.community_listing_sold(l))),
    jsonb_build_object('old_price', e.old_price, 'new_price', l.price, 'sold', public.community_listing_sold(l))
  FROM public.store_events e JOIN stores s ON s.id = e.seller_id JOIN public.listings l ON l.id = e.source_id AND l.seller_id = s.id
  WHERE e.kind IN ('price_drop','restock') AND e.created_at > now() - interval '30 days' AND public.community_listing_feed_visible(l)
    AND (e.kind <> 'price_drop' OR l.price <= e.new_price)
  UNION ALL
  SELECT 'event:'||e.id, 'store_update', e.seller_id, e.created_at, NULL, '/seller/'||s.username, NULL, 0, NULL,
    jsonb_build_object('first', e.first_publication, 'version', e.design_version)
  FROM public.store_events e JOIN stores s ON s.id = e.seller_id JOIN public.store_appearance a ON a.seller_id = s.id
  WHERE e.kind = 'store_update' AND e.created_at > now() - interval '30 days' AND a.published_at IS NOT NULL AND public.community_activity_preference(s.id,'store_design')
  UNION ALL
  SELECT 'show:'||sh.id, 'live_show', sh.seller_id, po.created_at, sh.title, '/shows/'||sh.id, COALESCE(sh.banner_url, sh.thumbnail_url), 0, NULL,
    jsonb_build_object('scheduled_for', sh.scheduled_for, 'live', false)
  FROM public.posts po JOIN stores s ON s.id = po.user_id JOIN public.scheduled_shows sh ON sh.id = po.activity_source_id AND sh.seller_id = s.id
  WHERE po.activity_kind = 'show' AND po.deleted_at IS NULL AND po.visibility = 'public' AND sh.scheduled_for > now() AND public.community_activity_preference(s.id,'show')
  UNION ALL
  SELECT 'live:'||ls.id, 'live_show', ls.seller_id, COALESCE(ls.started_at, ls.created_at), ls.title, '/live/'||ls.id, ls.thumbnail_url, 0, NULL,
    jsonb_build_object('live', true, 'flex', (COALESCE(ls.mode,'sale') = 'show_off' OR COALESCE(ls.stream_type,'sale') = 'show_off'))
  FROM public.live_streams ls JOIN stores s ON s.id = ls.seller_id
  WHERE ls.status = 'live' AND ls.is_active IS TRUE AND NOT COALESCE(ls.is_private,false) AND NOT COALESCE(ls.is_demo,false)
    AND COALESCE(ls.started_at, ls.created_at) > now() - interval '12 hours'
$function$;
REVOKE ALL ON FUNCTION public.following_stores_cards(uuid) FROM PUBLIC, anon, authenticated;