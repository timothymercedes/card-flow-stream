-- Following Stores (community enhancement, separate from launch readiness).
-- Store activity for followers, layout ratings per design version, per-store alert choices.

ALTER TABLE public.store_appearance
  ADD COLUMN IF NOT EXISTS design_version integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_announced_at timestamptz,
  ADD COLUMN IF NOT EXISTS announce_next boolean NOT NULL DEFAULT false;
-- Designs already published keep their look and become version 1 without any announcement (triggers are created below).
UPDATE public.store_appearance SET design_version = 1 WHERE published_at IS NOT NULL AND design_version = 0;

ALTER TABLE public.follows
  ADD COLUMN IF NOT EXISTS notify_price_drop boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS notify_store_update boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS public.store_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('store_update','price_drop','restock')),
  source_id uuid,
  design_version integer,
  first_publication boolean NOT NULL DEFAULT false,
  old_price numeric,
  new_price numeric,
  dedupe_key text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS store_events_seller_created ON public.store_events (seller_id, created_at DESC);
ALTER TABLE public.store_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.store_events FROM anon, authenticated;
GRANT ALL ON public.store_events TO service_role;

CREATE TABLE IF NOT EXISTS public.store_feed_seen (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  seen_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.store_feed_seen ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.store_feed_seen FROM anon, authenticated;
GRANT ALL ON public.store_feed_seen TO service_role;

CREATE TABLE IF NOT EXISTS public.store_layout_ratings (
  seller_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  design_version integer NOT NULL CHECK (design_version > 0),
  rater_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (seller_id, design_version, rater_id),
  CHECK (rater_id <> seller_id)
);
ALTER TABLE public.store_layout_ratings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.store_layout_ratings FROM anon, authenticated;
GRANT SELECT ON public.store_layout_ratings TO authenticated;
GRANT ALL ON public.store_layout_ratings TO service_role;
DROP POLICY IF EXISTS "Members read their own layout ratings" ON public.store_layout_ratings;
CREATE POLICY "Members read their own layout ratings" ON public.store_layout_ratings FOR SELECT TO authenticated USING (rater_id = auth.uid());

-- Either member has blocked the other.
CREATE OR REPLACE FUNCTION public.store_pair_blocked(_a uuid, _b uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_blocks b WHERE (b.blocker_id=_a AND b.blocked_id=_b) OR (b.blocker_id=_b AND b.blocked_id=_a))
$$;
REVOKE ALL ON FUNCTION public.store_pair_blocked(uuid,uuid) FROM PUBLIC, anon, authenticated;

-- Automatic posts may now carry the store design kind (same shape rules as before).
ALTER TABLE public.posts DROP CONSTRAINT IF EXISTS posts_community_activity_shape;
ALTER TABLE public.posts ADD CONSTRAINT posts_community_activity_shape CHECK ((((activity_kind IS NULL) AND (activity_source_id IS NULL) AND (activity_href IS NULL) AND (activity_updated_at IS NULL)) OR ((activity_kind = ANY (ARRAY['vault_announcement'::text, 'vault_item'::text, 'show'::text, 'seller'::text, 'achievement'::text, 'trade'::text, 'merchandise'::text, 'store_design'::text])) AND (activity_source_id IS NOT NULL) AND (activity_href IS NOT NULL) AND (activity_updated_at IS NOT NULL) AND (char_length(activity_href) <= 500) AND (activity_href ~ '^/[A-Za-z0-9/@._?=&%#:-]+$'::text) AND (activity_href !~ '^//'::text))));

-- Automatic posts: add the store design kind to the existing publisher and its visibility check.
CREATE OR REPLACE FUNCTION public.publish_community_activity(_owner uuid, _kind text, _source uuid, _caption text, _image_url text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE _username text; _href text; _image text;
BEGIN
  IF _kind NOT IN ('vault_announcement','vault_item','show','seller','achievement','trade','merchandise','store_design') OR NOT public.community_activity_preference(_owner,_kind) THEN RETURN; END IF;
  SELECT p.username INTO _username FROM public.profiles p WHERE p.id=_owner AND NOT COALESCE(p.is_demo,false);
  IF _username IS NULL OR NOT (_username ~ '^[A-Za-z0-9._-]{1,40}$') THEN RETURN; END IF;
  _caption := replace(_caption,'{{username}}','@'||_username);
  _href := CASE _kind
    WHEN 'vault_announcement' THEN '/vault/discover?owner='||_username
    WHEN 'vault_item' THEN '/vault/discover?owner='||_username||'&item='||_source::text
    WHEN 'trade' THEN '/vault/discover?owner='||_username||'&item='||_source::text
    WHEN 'show' THEN '/shows/'||_source::text
    WHEN 'seller' THEN '/seller/'||_username
    WHEN 'store_design' THEN '/seller/'||_username
    WHEN 'achievement' THEN '/rewards'
    WHEN 'merchandise' THEN '/market/'||_source::text
  END;
  _image := CASE WHEN _image_url IS NOT NULL AND char_length(_image_url)<=2000 AND _image_url ~ '^https://' THEN _image_url ELSE NULL END;
  INSERT INTO public.posts(user_id,username,caption,image_url,visibility,allow_comments,moderation_status,activity_kind,activity_source_id,activity_href,activity_updated_at)
  VALUES(_owner,_username,left(_caption,4000),_image,'public',true,'approved',_kind,_source,_href,now())
  ON CONFLICT (user_id,activity_kind,activity_source_id) WHERE activity_kind IS NOT NULL DO NOTHING;
END $function$;

CREATE OR REPLACE FUNCTION public.community_activity_current(_post posts)
 RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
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
    WHEN 'merchandise' THEN RETURN EXISTS(SELECT 1 FROM public.listings l WHERE l.id=_post.activity_source_id AND l.seller_id=_post.user_id AND public.community_listing_public(l));
    ELSE RETURN false;
  END CASE;
END $function$;

-- A published design gets the next version number; drafts and autosaves never do.
CREATE OR REPLACE FUNCTION public.store_design_version() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.design_version := CASE WHEN NEW.published_at IS NOT NULL THEN 1 ELSE 0 END;
  ELSIF NEW.published_at IS NOT NULL AND (OLD.published_at IS NULL OR NEW.published IS DISTINCT FROM OLD.published) THEN
    NEW.design_version := OLD.design_version + 1;
  ELSE
    NEW.design_version := OLD.design_version;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS store_design_version ON public.store_appearance;
CREATE TRIGGER store_design_version BEFORE INSERT OR UPDATE ON public.store_appearance FOR EACH ROW EXECUTE FUNCTION public.store_design_version();

-- One announcement for the first publication; later redesigns only when the seller asks, at most one per 24 hours.
CREATE OR REPLACE FUNCTION public.store_design_announce() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _first boolean; _p record; _ev uuid; _name text;
BEGIN
  IF NEW.published_at IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND NEW.design_version = OLD.design_version THEN RETURN NEW; END IF;
  _first := NEW.design_version = 1;
  BEGIN
    IF _first OR (NEW.announce_next AND (NEW.last_announced_at IS NULL OR NEW.last_announced_at <= now() - interval '24 hours')) THEN
      SELECT p.username, p.shop_name, p.store_logo_url, p.avatar_url, p.banner_url INTO _p FROM public.profiles p
        WHERE p.id = NEW.seller_id AND p.is_seller IS TRUE AND p.seller_status = 'approved' AND NOT COALESCE(p.is_demo,false);
      IF FOUND AND public.community_activity_preference(NEW.seller_id,'store_design') THEN
        INSERT INTO public.store_events(seller_id, kind, design_version, first_publication, dedupe_key)
          VALUES (NEW.seller_id, 'store_update', NEW.design_version, _first, 'store_update:'||NEW.seller_id||':'||NEW.design_version)
          ON CONFLICT (dedupe_key) DO NOTHING RETURNING id INTO _ev;
        IF _ev IS NOT NULL THEN
          _name := COALESCE(NULLIF(btrim(_p.shop_name),''), '@'||_p.username);
          PERFORM public.publish_community_activity(NEW.seller_id, 'store_design', _ev,
            CASE WHEN _first THEN _name||' ({{username}}) just published its store design. Visit the store and rate the layout.'
                 ELSE _name||' ({{username}}) redesigned its store. Take a look and rate the new layout.' END,
            COALESCE(_p.banner_url, _p.store_logo_url, _p.avatar_url));
          UPDATE public.store_appearance SET last_announced_at = now() WHERE seller_id = NEW.seller_id;
          BEGIN
            INSERT INTO public.notifications (user_id, type, body, link, sender_id)
            SELECT f.follower_id, 'announcement', _name||CASE WHEN _first THEN ' published its store design.' ELSE ' redesigned its store.' END, '/seller/'||_p.username, NEW.seller_id
            FROM public.follows f WHERE f.followee_id = NEW.seller_id AND f.notify_store_update AND NOT public.store_pair_blocked(f.follower_id, NEW.seller_id);
          EXCEPTION WHEN OTHERS THEN NULL; END;
        END IF;
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN NULL; -- an announcement must never stop a store from publishing
  END;
  IF NEW.announce_next THEN UPDATE public.store_appearance SET announce_next = false WHERE seller_id = NEW.seller_id; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS store_design_announce ON public.store_appearance;
CREATE TRIGGER store_design_announce AFTER INSERT OR UPDATE ON public.store_appearance FOR EACH ROW EXECUTE FUNCTION public.store_design_announce();

-- The seller's choice to announce the next redesign (first publication is always announced once).
CREATE OR REPLACE FUNCTION public.store_appearance_announce_next(_on boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'SIGN_IN_REQUIRED'; END IF;
  UPDATE public.store_appearance SET announce_next = COALESCE(_on,false) WHERE seller_id = auth.uid();
END $$;
REVOKE ALL ON FUNCTION public.store_appearance_announce_next(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.store_appearance_announce_next(boolean) TO authenticated;

-- Meaningful price drops (5% or more, at least 50 cents) and restocks on a seller's own public fixed-price listings.
CREATE OR REPLACE FUNCTION public.store_listing_events() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _kind text; _ev uuid; _name text;
BEGIN
  BEGIN
    IF NOT public.community_listing_public(NEW) OR COALESCE(NEW.is_auction,false) OR NOT public.community_activity_preference(NEW.seller_id,'merchandise') THEN RETURN NEW; END IF;
    IF OLD.price IS NOT NULL AND NEW.price IS NOT NULL AND NEW.price > 0 AND NEW.price <= OLD.price * 0.95 AND OLD.price - NEW.price >= 0.5 AND COALESCE(OLD.quantity,0) > 0 THEN _kind := 'price_drop';
    ELSIF COALESCE(OLD.quantity,0) = 0 AND COALESCE(NEW.quantity,0) > 0 AND NEW.created_at < now() - interval '1 hour' THEN _kind := 'restock';
    ELSE RETURN NEW; END IF;
    INSERT INTO public.store_events(seller_id, kind, source_id, old_price, new_price, dedupe_key)
      VALUES (NEW.seller_id, _kind, NEW.id, CASE WHEN _kind='price_drop' THEN OLD.price END, NEW.price, _kind||':'||NEW.id||':'||to_char(now() AT TIME ZONE 'utc','YYYYMMDD'))
      ON CONFLICT (dedupe_key) DO NOTHING RETURNING id INTO _ev;
    IF _ev IS NOT NULL AND _kind = 'price_drop' THEN
      SELECT COALESCE(NULLIF(btrim(shop_name),''), username) INTO _name FROM public.profiles WHERE id = NEW.seller_id;
      INSERT INTO public.notifications (user_id, type, body, link, sender_id)
      SELECT f.follower_id, 'listing', COALESCE(_name,'A store you follow')||' lowered a price: '||NEW.title, '/market/'||NEW.id, NEW.seller_id
      FROM public.follows f WHERE f.followee_id = NEW.seller_id AND f.notify_price_drop AND NOT public.store_pair_blocked(f.follower_id, NEW.seller_id);
    END IF;
  EXCEPTION WHEN OTHERS THEN NULL; -- store activity must never block a listing change
  END;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS store_listing_events ON public.listings;
CREATE TRIGGER store_listing_events AFTER UPDATE OF price, quantity ON public.listings FOR EACH ROW EXECUTE FUNCTION public.store_listing_events();

-- Cards for one member: only stores they explicitly follow, never blocked either way, only content that is public now.
CREATE OR REPLACE FUNCTION public.following_stores_cards(_me uuid)
RETURNS TABLE (id text, kind text, seller_id uuid, created_at timestamptz, title text, href text, image text, item_count integer, items jsonb, detail jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  WITH stores AS (
    SELECT p.id, p.username FROM public.follows f JOIN public.profiles p ON p.id = f.followee_id
    WHERE f.follower_id = _me AND p.is_seller IS TRUE AND p.seller_status = 'approved' AND NOT COALESCE(p.is_demo,false)
      AND NOT public.store_pair_blocked(_me, p.id)
  ), arrivals AS (
    SELECT s.id AS seller_id, s.username, date_trunc('hour', po.created_at) AS bucket, max(po.created_at) AS created_at, count(*)::int AS n,
      jsonb_agg(jsonb_build_object('id', l.id, 'title', l.title, 'image', l.image_url, 'price', COALESCE(l.price, l.buy_now_price, l.current_bid, l.starting_bid), 'auction', COALESCE(l.is_auction,false)) ORDER BY po.created_at DESC) AS items
    FROM public.posts po JOIN stores s ON s.id = po.user_id JOIN public.listings l ON l.id = po.activity_source_id AND l.seller_id = s.id
    WHERE po.activity_kind = 'merchandise' AND po.deleted_at IS NULL AND po.visibility = 'public' AND po.moderation_status = 'approved'
      AND po.created_at > now() - interval '30 days' AND public.community_listing_public(l) AND public.community_activity_preference(s.id,'merchandise')
    GROUP BY s.id, s.username, date_trunc('hour', po.created_at)
  )
  SELECT 'arrivals:'||a.seller_id||':'||extract(epoch FROM a.bucket)::bigint, 'new_arrivals', a.seller_id, a.created_at,
    CASE WHEN a.n = 1 THEN a.items->0->>'title' ELSE NULL END,
    CASE WHEN a.n = 1 THEN '/market/'||(a.items->0->>'id') ELSE '/seller/'||a.username END,
    a.items->0->>'image', a.n, (SELECT jsonb_agg(e) FROM (SELECT e FROM jsonb_array_elements(a.items) WITH ORDINALITY t(e, o) ORDER BY o LIMIT 6) x), NULL::jsonb
  FROM arrivals a
  UNION ALL
  SELECT 'event:'||e.id, e.kind, e.seller_id, e.created_at, l.title, '/market/'||l.id, l.image_url, 1,
    jsonb_build_array(jsonb_build_object('id', l.id, 'title', l.title, 'image', l.image_url, 'price', l.price, 'auction', false)),
    jsonb_build_object('old_price', e.old_price, 'new_price', l.price)
  FROM public.store_events e JOIN stores s ON s.id = e.seller_id JOIN public.listings l ON l.id = e.source_id AND l.seller_id = s.id
  WHERE e.kind IN ('price_drop','restock') AND e.created_at > now() - interval '30 days' AND public.community_listing_public(l)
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
    jsonb_build_object('live', true)
  FROM public.live_streams ls JOIN stores s ON s.id = ls.seller_id
  WHERE ls.status = 'live' AND ls.is_active IS TRUE AND NOT COALESCE(ls.is_private,false) AND NOT COALESCE(ls.is_demo,false) AND COALESCE(ls.mode,'sale') <> 'flex'
    AND COALESCE(ls.started_at, ls.created_at) > now() - interval '12 hours'
$$;
REVOKE ALL ON FUNCTION public.following_stores_cards(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.following_stores_feed(_filter text DEFAULT 'all', _limit integer DEFAULT 40) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT jsonb_build_object(
    'seen_at', (SELECT seen_at FROM public.store_feed_seen WHERE user_id = auth.uid()),
    'stores', (SELECT count(*) FROM public.follows f JOIN public.profiles p ON p.id = f.followee_id WHERE f.follower_id = auth.uid() AND p.is_seller IS TRUE AND p.seller_status = 'approved' AND NOT COALESCE(p.is_demo,false) AND NOT public.store_pair_blocked(auth.uid(), p.id)),
    'cards', COALESCE((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC) FROM (
      SELECT c.*, p.username, p.shop_name, COALESCE(p.store_logo_url, p.avatar_url) AS logo, p.banner_url AS banner,
        c.created_at > COALESCE((SELECT seen_at FROM public.store_feed_seen WHERE user_id = auth.uid()), '-infinity'::timestamptz) AS unread
      FROM public.following_stores_cards(auth.uid()) c JOIN public.profiles p ON p.id = c.seller_id
      WHERE CASE COALESCE(_filter,'all') WHEN 'all' THEN true WHEN 'new_arrivals' THEN c.kind = 'new_arrivals'
        WHEN 'price_drops' THEN c.kind IN ('price_drop','restock') WHEN 'store_updates' THEN c.kind = 'store_update' WHEN 'live_shows' THEN c.kind = 'live_show' ELSE false END
      ORDER BY c.created_at DESC LIMIT LEAST(GREATEST(COALESCE(_limit,40),1),100)) x), '[]'::jsonb))
  WHERE auth.uid() IS NOT NULL
$$;
REVOKE ALL ON FUNCTION public.following_stores_feed(text,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.following_stores_feed(text,integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.following_stores_unread() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT CASE WHEN auth.uid() IS NULL THEN 0 ELSE (SELECT count(*)::int FROM public.following_stores_cards(auth.uid()) c
    WHERE c.created_at > COALESCE((SELECT seen_at FROM public.store_feed_seen WHERE user_id = auth.uid()), '-infinity'::timestamptz)) END
$$;
REVOKE ALL ON FUNCTION public.following_stores_unread() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.following_stores_unread() TO authenticated;

CREATE OR REPLACE FUNCTION public.following_stores_mark_seen() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN; END IF;
  INSERT INTO public.store_feed_seen(user_id, seen_at) VALUES (auth.uid(), now()) ON CONFLICT (user_id) DO UPDATE SET seen_at = now();
END $$;
REVOKE ALL ON FUNCTION public.following_stores_mark_seen() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.following_stores_mark_seen() TO authenticated;

-- The stores a member follows, with their alert choices for each.
CREATE OR REPLACE FUNCTION public.following_stores_list() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'shop_name', p.shop_name, 'logo', COALESCE(p.store_logo_url, p.avatar_url),
    'followed_at', f.created_at, 'notify_on_live', f.notify_on_live, 'notify_new_listing', f.notify_new_listing, 'notify_auction_start', f.notify_auction_start,
    'notify_promotions', f.notify_promotions, 'notify_price_drop', f.notify_price_drop, 'notify_store_update', f.notify_store_update) ORDER BY f.created_at DESC), '[]'::jsonb)
  FROM public.follows f JOIN public.profiles p ON p.id = f.followee_id
  WHERE f.follower_id = auth.uid() AND p.is_seller IS TRUE AND p.seller_status = 'approved' AND NOT COALESCE(p.is_demo,false) AND NOT public.store_pair_blocked(auth.uid(), p.id)
$$;
REVOKE ALL ON FUNCTION public.following_stores_list() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.following_stores_list() TO authenticated;

-- Alert choices are saved here: followers had no way to change a follow record, so the existing switches never saved.
CREATE OR REPLACE FUNCTION public.set_follow_alert(_seller uuid, _key text, _on boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _n integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'SIGN_IN_REQUIRED'; END IF;
  IF _key NOT IN ('notify_on_live','notify_new_listing','notify_auction_start','notify_promotions','notify_price_drop','notify_store_update') OR _on IS NULL THEN RAISE EXCEPTION 'INVALID_ALERT'; END IF;
  UPDATE public.follows SET
    notify_on_live = CASE WHEN _key = 'notify_on_live' THEN _on ELSE notify_on_live END,
    notify_new_listing = CASE WHEN _key = 'notify_new_listing' THEN _on ELSE notify_new_listing END,
    notify_auction_start = CASE WHEN _key = 'notify_auction_start' THEN _on ELSE notify_auction_start END,
    notify_promotions = CASE WHEN _key = 'notify_promotions' THEN _on ELSE notify_promotions END,
    notify_price_drop = CASE WHEN _key = 'notify_price_drop' THEN _on ELSE notify_price_drop END,
    notify_store_update = CASE WHEN _key = 'notify_store_update' THEN _on ELSE notify_store_update END
  WHERE follower_id = auth.uid() AND followee_id = _seller;
  GET DIAGNOSTICS _n = ROW_COUNT;
  RETURN _n = 1;
END $$;
REVOKE ALL ON FUNCTION public.set_follow_alert(uuid,text,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_follow_alert(uuid,text,boolean) TO authenticated;

-- Layout rating: 1 to 5, one per member per design version, never your own store, never across a block.
CREATE OR REPLACE FUNCTION public.rate_store_layout(_seller uuid, _rating integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _me uuid := auth.uid(); _v integer;
BEGIN
  IF _me IS NULL THEN RAISE EXCEPTION 'SIGN_IN_REQUIRED'; END IF;
  IF _me = _seller THEN RAISE EXCEPTION 'OWN_STORE'; END IF;
  IF _rating IS NULL OR _rating < 1 OR _rating > 5 THEN RAISE EXCEPTION 'INVALID_RATING'; END IF;
  IF public.store_pair_blocked(_me, _seller) THEN RAISE EXCEPTION 'STORE_UNAVAILABLE'; END IF;
  SELECT a.design_version INTO _v FROM public.store_appearance a JOIN public.profiles p ON p.id = a.seller_id
    WHERE a.seller_id = _seller AND a.published_at IS NOT NULL AND a.design_version > 0 AND p.is_seller IS TRUE AND p.seller_status = 'approved' AND NOT COALESCE(p.is_demo,false);
  IF _v IS NULL THEN RAISE EXCEPTION 'STORE_UNAVAILABLE'; END IF;
  INSERT INTO public.store_layout_ratings(seller_id, design_version, rater_id, rating) VALUES (_seller, _v, _me, _rating)
    ON CONFLICT (seller_id, design_version, rater_id) DO UPDATE SET rating = excluded.rating, updated_at = now();
  RETURN public.store_layout_rating(_seller);
END $$;

-- Average and count only; who rated what is never shown.
CREATE OR REPLACE FUNCTION public.store_layout_rating(_seller uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT jsonb_build_object('version', a.design_version,
    'count', (SELECT count(*) FROM public.store_layout_ratings r WHERE r.seller_id = a.seller_id AND r.design_version = a.design_version),
    'average', (SELECT round(avg(r.rating)::numeric, 1) FROM public.store_layout_ratings r WHERE r.seller_id = a.seller_id AND r.design_version = a.design_version),
    'mine', (SELECT r.rating FROM public.store_layout_ratings r WHERE r.seller_id = a.seller_id AND r.design_version = a.design_version AND r.rater_id = auth.uid()),
    'can_rate', auth.uid() IS NOT NULL AND auth.uid() <> a.seller_id AND NOT public.store_pair_blocked(auth.uid(), a.seller_id))
  FROM public.store_appearance a JOIN public.profiles p ON p.id = a.seller_id
  WHERE a.seller_id = _seller AND a.published_at IS NOT NULL AND a.design_version > 0 AND p.is_seller IS TRUE AND p.seller_status = 'approved'
$$;
REVOKE ALL ON FUNCTION public.rate_store_layout(uuid,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rate_store_layout(uuid,integer) TO authenticated;
REVOKE ALL ON FUNCTION public.store_layout_rating(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.store_layout_rating(uuid) TO anon, authenticated;
