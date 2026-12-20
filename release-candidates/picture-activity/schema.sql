-- Picture and store design updates in the Community Feed (Owner directive, Dec 20 2026).
-- Replaces four live steps (compared with live-hashes.txt before the rehearsal), adds one trigger and lets the shape
-- rule on posts accept the four picture kinds. No table, column, grant or policy changes. A picture post is visible only while its picture is public in the member's
-- Photos, so hiding or deleting the picture hides the post at once; the "pictures" choice in a member's
-- Community activity settings switches the whole family off.
-- The shape rule on automatic posts accepts the four picture kinds; nothing else about it changes.
ALTER TABLE public.posts DROP CONSTRAINT IF EXISTS posts_community_activity_shape, ADD CONSTRAINT posts_community_activity_shape CHECK ((activity_kind IS NULL AND activity_source_id IS NULL AND activity_href IS NULL AND activity_updated_at IS NULL) OR (activity_kind = ANY (ARRAY['vault_announcement','vault_item','show','seller','achievement','trade','merchandise','store_design','profile_picture','cover_photo','store_logo','store_banner']) AND activity_source_id IS NOT NULL AND activity_href IS NOT NULL AND activity_updated_at IS NOT NULL AND char_length(activity_href) <= 500 AND activity_href ~ '^/[A-Za-z0-9/@._?=&%#:-]+$' AND activity_href !~ '^//'));

CREATE OR REPLACE FUNCTION public.community_activity_preference(_owner uuid, _kind text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE((
    SELECT (s.payload #>> '{communityActivity,enabled}') IS DISTINCT FROM 'false'
      AND (s.payload #>> ARRAY['communityActivity','kinds',CASE WHEN _kind IN ('vault_announcement','vault_item') THEN 'vault' WHEN _kind IN ('profile_picture','cover_photo','store_logo','store_banner') THEN 'pictures' ELSE _kind END]) IS DISTINCT FROM 'false'
    FROM public.member_synced_state s WHERE s.user_id=_owner AND s.kind='activity'
  ),true)
$function$;

CREATE OR REPLACE FUNCTION public.community_activity_current(_post posts)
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
    WHEN 'merchandise' THEN RETURN EXISTS(SELECT 1 FROM public.listings l WHERE l.id=_post.activity_source_id AND l.seller_id=_post.user_id AND public.community_listing_public(l));
    -- A picture update is shown only while the picture itself is still public in the member's Photos.
    WHEN 'profile_picture' THEN RETURN EXISTS(SELECT 1 FROM public.member_media_history m WHERE m.id=_post.activity_source_id AND m.user_id=_post.user_id AND m.kind='profile_picture' AND m.bucket='avatars' AND m.visibility='public');
    WHEN 'store_logo', 'store_banner' THEN RETURN EXISTS(SELECT 1 FROM public.member_media_history m WHERE m.id=_post.activity_source_id AND m.user_id=_post.user_id AND m.kind=_post.activity_kind AND m.bucket='listing-images' AND m.visibility='public')
      AND EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=_post.user_id AND p.is_seller IS TRUE AND p.seller_status='approved' AND NOT COALESCE(p.is_demo,false));
    WHEN 'cover_photo' THEN RETURN EXISTS(SELECT 1 FROM public.member_media_history m WHERE m.id=_post.activity_source_id AND m.user_id=_post.user_id AND m.kind='cover_photo' AND m.visibility='public')
      AND EXISTS(SELECT 1 FROM public.personal_social_identities i WHERE i.user_id=_post.user_id AND i.audience='public');
    ELSE RETURN false;
  END CASE;
END $function$;

CREATE OR REPLACE FUNCTION public.publish_community_activity(_owner uuid, _kind text, _source uuid, _caption text, _image_url text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _username text; _href text; _image text;
BEGIN
  IF _kind NOT IN ('vault_announcement','vault_item','show','seller','achievement','trade','merchandise','store_design','profile_picture','cover_photo','store_logo','store_banner') OR NOT public.community_activity_preference(_owner,_kind) THEN RETURN; END IF;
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
    WHEN 'profile_picture' THEN '/@'||_username
    WHEN 'cover_photo' THEN '/@'||_username
    WHEN 'store_logo' THEN '/seller/'||_username
    WHEN 'store_banner' THEN '/seller/'||_username
  END;
  _image := CASE WHEN _image_url IS NOT NULL AND char_length(_image_url)<=2000 AND _image_url ~ '^https://' THEN _image_url ELSE NULL END;
  INSERT INTO public.posts(user_id,username,caption,image_url,visibility,allow_comments,moderation_status,activity_kind,activity_source_id,activity_href,activity_updated_at)
  VALUES(_owner,_username,left(_caption,4000),_image,'public',true,'approved',_kind,_source,_href,now())
  ON CONFLICT (user_id,activity_kind,activity_source_id) WHERE activity_kind IS NOT NULL DO NOTHING;
END $function$;

CREATE OR REPLACE FUNCTION public.store_design_announce()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _first boolean; _p record; _ev uuid; _name text;
BEGIN
  IF NEW.published_at IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND NEW.design_version = OLD.design_version THEN RETURN NEW; END IF;
  _first := NEW.design_version = 1;
  BEGIN
    -- Every published redesign is announced without the seller asking; repeated saves give at most one a day.
    IF _first OR NEW.last_announced_at IS NULL OR NEW.last_announced_at <= now() - interval '24 hours' THEN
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
END $function$;

-- A new profile picture, cover photo, store logo or store banner becomes one Community post. Several changes
-- within thirty minutes keep one post, which then shows the newest picture and keeps its reactions and comments.
CREATE OR REPLACE FUNCTION public.member_media_activity()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _url text; _want text; _recent uuid;
BEGIN
  BEGIN
    IF NEW.is_current IS NOT TRUE OR NEW.visibility <> 'public' OR NEW.source <> 'upload'
       OR NEW.kind NOT IN ('profile_picture','cover_photo','store_logo','store_banner') THEN RETURN NEW; END IF;
    IF NEW.kind <> 'cover_photo' THEN
      SELECT split_part(CASE NEW.kind WHEN 'profile_picture' THEN p.avatar_url WHEN 'store_logo' THEN p.store_logo_url ELSE p.banner_url END,'?',1)
        INTO _url FROM public.profiles p WHERE p.id = NEW.user_id;
      -- Only the picture really in use, kept in the member's own folder, is announced with its picture.
      _want := '/storage/v1/object/public/'||NEW.bucket||'/'||NEW.object_path;
      IF _url IS NULL OR _url !~ '^https://' OR right(_url, char_length(_want)) <> _want OR split_part(NEW.object_path,'/',1) <> NEW.user_id::text THEN RETURN NEW; END IF;
    END IF;
    SELECT x.id INTO _recent FROM public.posts x WHERE x.user_id = NEW.user_id AND x.activity_kind = NEW.kind AND x.deleted_at IS NULL
      AND x.created_at > now() - interval '30 minutes' ORDER BY x.created_at DESC LIMIT 1;
    IF _recent IS NOT NULL THEN
      UPDATE public.posts SET activity_source_id = NEW.id, image_url = _url, activity_updated_at = now() WHERE id = _recent;
    ELSE
      PERFORM public.publish_community_activity(NEW.user_id, NEW.kind, NEW.id,
        CASE NEW.kind WHEN 'profile_picture' THEN '{{username}} updated their profile picture.'
                      WHEN 'cover_photo' THEN '{{username}} updated their cover photo.'
                      WHEN 'store_logo' THEN '{{username}} updated their store logo.'
                      ELSE '{{username}} updated their store banner.' END, _url);
    END IF;
  EXCEPTION WHEN OTHERS THEN NULL; -- an announcement must never stop a picture from being saved
  END;
  RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION public.member_media_activity() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS member_media_activity ON public.member_media_history;
CREATE TRIGGER member_media_activity AFTER INSERT ON public.member_media_history FOR EACH ROW EXECUTE FUNCTION public.member_media_activity();
