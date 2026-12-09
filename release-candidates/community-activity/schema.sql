-- P2-06 reviewed final reference: live as 0156 plus the deleted-post fix in 0157.
-- Reuses ordinary posts and their existing reactions/comments/reposts/shares/soft deletion. No new table and no
-- Vault value/cost/purchase field is read or copied. Member choices already sync in member_synced_state.activity.

ALTER TABLE public.posts
  ADD COLUMN activity_kind text,
  ADD COLUMN activity_source_id uuid,
  ADD COLUMN activity_href text,
  ADD COLUMN activity_updated_at timestamptz;
ALTER TABLE public.posts ADD CONSTRAINT posts_community_activity_shape CHECK (
  (activity_kind IS NULL AND activity_source_id IS NULL AND activity_href IS NULL AND activity_updated_at IS NULL)
  OR
  (activity_kind IN ('vault_announcement','vault_item','show','seller','achievement','trade','merchandise')
    AND activity_source_id IS NOT NULL AND activity_href IS NOT NULL AND activity_updated_at IS NOT NULL
    AND char_length(activity_href) <= 500 AND activity_href ~ '^/[A-Za-z0-9/@._?=&%#:-]+$' AND activity_href !~ '^//')
);
CREATE UNIQUE INDEX posts_community_activity_unique ON public.posts(user_id,activity_kind,activity_source_id) WHERE activity_kind IS NOT NULL;
CREATE INDEX posts_community_activity_source ON public.posts(activity_kind,activity_source_id) WHERE activity_kind IS NOT NULL;

-- A malformed preference can never break the underlying Vault/show/listing write. Missing choices mean the
-- approved default: eligible public activity is shared. Explicit false opts out one family or everything.
CREATE FUNCTION public.community_activity_preference(_owner uuid,_kind text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT COALESCE((
    SELECT (s.payload #>> '{communityActivity,enabled}') IS DISTINCT FROM 'false'
      AND (s.payload #>> ARRAY['communityActivity','kinds',CASE WHEN _kind IN ('vault_announcement','vault_item') THEN 'vault' ELSE _kind END]) IS DISTINCT FROM 'false'
    FROM public.member_synced_state s WHERE s.user_id=_owner AND s.kind='activity'
  ),true)
$$;
REVOKE ALL ON FUNCTION public.community_activity_preference(uuid,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.community_listing_public(_row public.listings)
RETURNS boolean LANGUAGE sql STABLE SET search_path=public AS $$
  SELECT _row.visibility='public' AND NOT COALESCE(_row.is_demo,false) AND _row.closed_at IS NULL
    AND _row.expires_at>now() AND COALESCE(_row.quantity,0)>0 AND COALESCE(_row.auction_status,'active')='active'
    AND _row.channel IN ('marketplace','pb_store')
$$;
REVOKE ALL ON FUNCTION public.community_listing_public(public.listings) FROM PUBLIC,anon,authenticated,service_role;

-- Re-derived on every post, comment, reaction, repost and share read through the existing caller-scoped rules.
-- Owners can still find and delete their own automatic post; nobody else sees it after revocation or opt-out.
CREATE FUNCTION public.community_activity_current(_post public.posts)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF _post.activity_kind IS NULL THEN RETURN true; END IF;
  IF NOT public.community_activity_preference(_post.user_id,_post.activity_kind) THEN RETURN false; END IF;
  CASE _post.activity_kind
    WHEN 'vault_announcement' THEN RETURN EXISTS(SELECT 1 FROM public.vault_cards v WHERE v.user_id=_post.user_id AND v.visibility='public' AND NOT COALESCE(v.is_demo,false) AND NOT COALESCE(v.is_sold,false));
    WHEN 'vault_item' THEN RETURN EXISTS(SELECT 1 FROM public.vault_cards v WHERE v.id=_post.activity_source_id AND v.user_id=_post.user_id AND v.visibility='public' AND NOT COALESCE(v.is_demo,false) AND NOT COALESCE(v.is_sold,false));
    WHEN 'trade' THEN RETURN EXISTS(SELECT 1 FROM public.vault_cards v WHERE v.id=_post.activity_source_id AND v.user_id=_post.user_id AND v.visibility='public' AND v.accept_trades IS TRUE AND v.collection_only IS NOT TRUE AND NOT COALESCE(v.is_demo,false) AND NOT COALESCE(v.is_sold,false));
    WHEN 'show' THEN RETURN EXISTS(SELECT 1 FROM public.scheduled_shows s WHERE s.id=_post.activity_source_id AND s.seller_id=_post.user_id AND s.scheduled_for>now());
    WHEN 'seller' THEN RETURN EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=_post.user_id AND p.is_seller IS TRUE AND p.seller_status='approved' AND NOT COALESCE(p.is_demo,false));
    WHEN 'achievement' THEN RETURN EXISTS(SELECT 1 FROM public.user_achievements u JOIN public.achievements a ON a.id=u.achievement_id WHERE u.id=_post.activity_source_id AND u.user_id=_post.user_id AND NOT COALESCE(a.is_secret,false) AND lower(COALESCE(a.category,''))<>'arena' AND lower(a.slug) NOT LIKE 'arena%');
    WHEN 'merchandise' THEN RETURN EXISTS(SELECT 1 FROM public.listings l WHERE l.id=_post.activity_source_id AND l.seller_id=_post.user_id AND public.community_listing_public(l));
    ELSE RETURN false;
  END CASE;
END $$;
REVOKE ALL ON FUNCTION public.community_activity_current(public.posts) FROM PUBLIC,anon,authenticated,service_role;

-- Only trigger-owned server code can create automatic rows or alter their identity/link/preview fields.
CREATE FUNCTION public.publish_community_activity(_owner uuid,_kind text,_source uuid,_caption text,_image_url text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _username text; _href text; _image text;
BEGIN
  IF _kind NOT IN ('vault_announcement','vault_item','show','seller','achievement','trade','merchandise') OR NOT public.community_activity_preference(_owner,_kind) THEN RETURN; END IF;
  SELECT p.username INTO _username FROM public.profiles p WHERE p.id=_owner AND NOT COALESCE(p.is_demo,false);
  IF _username IS NULL OR NOT (_username ~ '^[A-Za-z0-9._-]{1,40}$') THEN RETURN; END IF;
  _caption := replace(_caption,'{{username}}','@'||_username);
  _href := CASE _kind
    WHEN 'vault_announcement' THEN '/vault/discover?owner='||_username
    WHEN 'vault_item' THEN '/vault/discover?owner='||_username||'&item='||_source::text
    WHEN 'trade' THEN '/vault/discover?owner='||_username||'&item='||_source::text
    WHEN 'show' THEN '/shows/'||_source::text
    WHEN 'seller' THEN '/seller/'||_username
    WHEN 'achievement' THEN '/rewards'
    WHEN 'merchandise' THEN '/market/'||_source::text
  END;
  _image := CASE WHEN _image_url IS NOT NULL AND char_length(_image_url)<=2000 AND _image_url ~ '^https://' THEN _image_url ELSE NULL END;
  INSERT INTO public.posts(user_id,username,caption,image_url,visibility,allow_comments,moderation_status,activity_kind,activity_source_id,activity_href,activity_updated_at)
  VALUES(_owner,_username,left(_caption,4000),_image,'public',true,'approved',_kind,_source,_href,now())
  ON CONFLICT (user_id,activity_kind,activity_source_id) WHERE activity_kind IS NOT NULL DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION public.publish_community_activity(uuid,text,uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.guard_community_activity_post() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
  IF current_user IN ('anon','authenticated') AND (
    (TG_OP='INSERT' AND (NEW.activity_kind IS NOT NULL OR NEW.activity_source_id IS NOT NULL OR NEW.activity_href IS NOT NULL OR NEW.activity_updated_at IS NOT NULL))
    OR (TG_OP='UPDATE' AND (NEW.activity_kind IS DISTINCT FROM OLD.activity_kind OR NEW.activity_source_id IS DISTINCT FROM OLD.activity_source_id OR NEW.activity_href IS DISTINCT FROM OLD.activity_href OR NEW.activity_updated_at IS DISTINCT FROM OLD.activity_updated_at OR (OLD.activity_kind IS NOT NULL AND NEW.image_url IS DISTINCT FROM OLD.image_url)))
  ) THEN RAISE EXCEPTION 'Automatic activity fields require the server'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_community_activity_post() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER posts_guard_community_activity BEFORE INSERT OR UPDATE ON public.posts FOR EACH ROW EXECUTE FUNCTION public.guard_community_activity_post();

CREATE FUNCTION public.touch_community_activity(_owner uuid,_source uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$
  UPDATE public.posts SET activity_updated_at=now() WHERE activity_kind IS NOT NULL AND deleted_at IS NULL
    AND (activity_source_id=_source OR (activity_kind='vault_announcement' AND user_id=_owner));
$$;
REVOKE ALL ON FUNCTION public.touch_community_activity(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.community_vault_activity() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _public boolean; _trade boolean; _entered boolean; _other boolean;
BEGIN
  IF TG_OP='DELETE' THEN PERFORM public.touch_community_activity(OLD.user_id,OLD.id); RETURN OLD; END IF;
  _public := NEW.visibility='public' AND NOT COALESCE(NEW.is_demo,false) AND NOT COALESCE(NEW.is_sold,false);
  _trade := NEW.accept_trades IS TRUE AND NEW.collection_only IS NOT TRUE;
  IF TG_OP='UPDATE' THEN PERFORM public.touch_community_activity(NEW.user_id,NEW.id); END IF;
  _entered := TG_OP='INSERT' OR OLD.visibility IS DISTINCT FROM NEW.visibility OR OLD.is_demo IS DISTINCT FROM NEW.is_demo OR OLD.is_sold IS DISTINCT FROM NEW.is_sold;
  IF _public AND _entered THEN
    SELECT EXISTS(SELECT 1 FROM public.vault_cards v WHERE v.user_id=NEW.user_id AND v.id<>NEW.id AND v.visibility='public' AND NOT COALESCE(v.is_demo,false) AND NOT COALESCE(v.is_sold,false)) INTO _other;
    IF NOT _other THEN PERFORM public.publish_community_activity(NEW.user_id,'vault_announcement',NEW.user_id,'{{username}} just made their Vault public!',NULL); END IF;
    -- One action that both shares and opens an item to trade makes one item post, not two.
    PERFORM public.publish_community_activity(NEW.user_id,CASE WHEN _trade THEN 'trade' ELSE 'vault_item' END,NEW.id,
      CASE WHEN _trade THEN 'An item was made available for trade: ' ELSE 'An item was added to a public Vault: ' END||NEW.name,NEW.image_url);
  ELSIF _public AND _trade AND TG_OP='UPDATE' AND (OLD.accept_trades IS NOT TRUE OR OLD.collection_only IS TRUE) THEN
    PERFORM public.publish_community_activity(NEW.user_id,'trade',NEW.id,'An item was made available for trade: '||NEW.name,NEW.image_url);
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.community_vault_activity() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER community_vault_activity_insert AFTER INSERT ON public.vault_cards FOR EACH ROW EXECUTE FUNCTION public.community_vault_activity();
CREATE TRIGGER community_vault_activity_update AFTER UPDATE OF visibility,is_demo,is_sold,name,image_url,accept_trades,trade_plus_cash,collection_only,user_id ON public.vault_cards FOR EACH ROW EXECUTE FUNCTION public.community_vault_activity();
CREATE TRIGGER community_vault_activity_delete AFTER DELETE ON public.vault_cards FOR EACH ROW EXECUTE FUNCTION public.community_vault_activity();

CREATE FUNCTION public.community_show_activity() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF TG_OP='DELETE' THEN PERFORM public.touch_community_activity(OLD.seller_id,OLD.id); RETURN OLD; END IF;
  IF TG_OP='UPDATE' THEN PERFORM public.touch_community_activity(NEW.seller_id,NEW.id); END IF;
  IF NEW.scheduled_for>now() AND (TG_OP='INSERT' OR OLD.scheduled_for IS DISTINCT FROM NEW.scheduled_for) THEN
    PERFORM public.publish_community_activity(NEW.seller_id,'show',NEW.id,'A show was scheduled: '||NEW.title,COALESCE(NEW.thumbnail_url,NEW.banner_url));
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.community_show_activity() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER community_show_activity_insert AFTER INSERT ON public.scheduled_shows FOR EACH ROW EXECUTE FUNCTION public.community_show_activity();
CREATE TRIGGER community_show_activity_update AFTER UPDATE OF scheduled_for,seller_id,title,thumbnail_url,banner_url ON public.scheduled_shows FOR EACH ROW EXECUTE FUNCTION public.community_show_activity();
CREATE TRIGGER community_show_activity_delete AFTER DELETE ON public.scheduled_shows FOR EACH ROW EXECUTE FUNCTION public.community_show_activity();

CREATE FUNCTION public.community_seller_activity() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _eligible boolean;
BEGIN
  _eligible := NEW.is_seller IS TRUE AND NEW.seller_status='approved' AND NOT COALESCE(NEW.is_demo,false);
  PERFORM public.touch_community_activity(NEW.id,NEW.id);
  IF _eligible AND (TG_OP='INSERT' OR OLD.is_seller IS NOT TRUE OR OLD.seller_status IS DISTINCT FROM 'approved' OR OLD.is_demo IS TRUE) THEN
    PERFORM public.publish_community_activity(NEW.id,'seller',NEW.id,'A new seller store is open.',COALESCE(NEW.store_logo_url,NEW.avatar_url));
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.community_seller_activity() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER community_seller_activity_insert AFTER INSERT ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.community_seller_activity();
CREATE TRIGGER community_seller_activity_update AFTER UPDATE OF is_seller,seller_status,is_demo,username,store_logo_url,avatar_url ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.community_seller_activity();

CREATE FUNCTION public.community_achievement_activity() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _title text; _eligible boolean;
BEGIN
  IF TG_OP='DELETE' THEN PERFORM public.touch_community_activity(OLD.user_id,OLD.id); RETURN OLD; END IF;
  SELECT a.title,(NOT COALESCE(a.is_secret,false) AND lower(COALESCE(a.category,''))<>'arena' AND lower(a.slug) NOT LIKE 'arena%') INTO _title,_eligible FROM public.achievements a WHERE a.id=NEW.achievement_id;
  IF _eligible AND _title IS NOT NULL THEN PERFORM public.publish_community_activity(NEW.user_id,'achievement',NEW.id,'An achievement was earned: '||_title,NULL); END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.community_achievement_activity() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER community_achievement_activity_insert AFTER INSERT ON public.user_achievements FOR EACH ROW EXECUTE FUNCTION public.community_achievement_activity();
CREATE TRIGGER community_achievement_activity_delete AFTER DELETE ON public.user_achievements FOR EACH ROW EXECUTE FUNCTION public.community_achievement_activity();

CREATE FUNCTION public.community_achievement_definition_activity() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  UPDATE public.posts p SET activity_updated_at=now() FROM public.user_achievements u
    WHERE p.activity_kind='achievement' AND p.activity_source_id=u.id AND u.achievement_id=OLD.id AND p.deleted_at IS NULL;
  RETURN COALESCE(NEW,OLD);
END $$;
REVOKE ALL ON FUNCTION public.community_achievement_definition_activity() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER community_achievement_definition_update AFTER UPDATE OF is_secret,category,slug ON public.achievements FOR EACH ROW EXECUTE FUNCTION public.community_achievement_definition_activity();
CREATE TRIGGER community_achievement_definition_delete AFTER DELETE ON public.achievements FOR EACH ROW EXECUTE FUNCTION public.community_achievement_definition_activity();

CREATE FUNCTION public.community_merchandise_activity() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF TG_OP='DELETE' THEN PERFORM public.touch_community_activity(OLD.seller_id,OLD.id); RETURN OLD; END IF;
  IF TG_OP='UPDATE' THEN PERFORM public.touch_community_activity(NEW.seller_id,NEW.id); END IF;
  IF public.community_listing_public(NEW) AND (TG_OP='INSERT' OR NOT public.community_listing_public(OLD)) THEN
    PERFORM public.publish_community_activity(NEW.seller_id,'merchandise',NEW.id,'New public merchandise: '||NEW.title,NEW.image_url);
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.community_merchandise_activity() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER community_merchandise_activity_insert AFTER INSERT ON public.listings FOR EACH ROW EXECUTE FUNCTION public.community_merchandise_activity();
CREATE TRIGGER community_merchandise_activity_update AFTER UPDATE OF visibility,is_demo,closed_at,expires_at,quantity,auction_status,channel,seller_id,title,image_url ON public.listings FOR EACH ROW EXECUTE FUNCTION public.community_merchandise_activity();
CREATE TRIGGER community_merchandise_activity_delete AFTER DELETE ON public.listings FOR EACH ROW EXECUTE FUNCTION public.community_merchandise_activity();

CREATE FUNCTION public.community_activity_preference_changed() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF COALESCE(NEW.kind,OLD.kind)='activity' AND COALESCE(NEW.payload,OLD.payload) ? 'communityActivity' THEN
    UPDATE public.posts SET activity_updated_at=now() WHERE user_id=COALESCE(NEW.user_id,OLD.user_id) AND activity_kind IS NOT NULL AND deleted_at IS NULL;
  END IF;
  RETURN COALESCE(NEW,OLD);
END $$;
REVOKE ALL ON FUNCTION public.community_activity_preference_changed() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER community_activity_preference_changed AFTER INSERT OR UPDATE OR DELETE ON public.member_synced_state FOR EACH ROW EXECUTE FUNCTION public.community_activity_preference_changed();

-- Preserve the existing public signatures/grants while adding the live source check.
CREATE OR REPLACE FUNCTION public.social_post_visible(_post uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT EXISTS(SELECT 1 FROM public.posts p WHERE p.id=_post AND p.deleted_at IS NULL AND (p.user_id=auth.uid() OR (p.moderation_status='approved' AND public.community_activity_current(p) AND public.social_audience_visible(p.user_id,p.visibility)))) $function$;
REVOKE ALL ON FUNCTION public.social_post_visible(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.social_post_visible(uuid) TO anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.social_post_interactable(_post uuid,_comment boolean DEFAULT false)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT auth.uid() IS NOT NULL AND EXISTS(SELECT 1 FROM public.posts p WHERE p.id=_post AND p.deleted_at IS NULL AND p.moderation_status='approved' AND public.community_activity_current(p) AND public.social_audience_visible(p.user_id,p.visibility) AND (NOT _comment OR p.allow_comments)) $function$;
REVOKE ALL ON FUNCTION public.social_post_interactable(uuid,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.social_post_interactable(uuid,boolean) TO authenticated,service_role;
