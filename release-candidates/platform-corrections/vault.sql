-- REVIEW CANDIDATE. Public Vault announcements follow the Vault's own setting.
-- Today an item marked Public is announced in Community even when its owner's Vault is closed, although nobody
-- can open the item. After this, Vault announcements exist and show only while the Vault itself is open to the
-- public; closing the Vault hides them at once and reopening shows them again. Opening a Vault makes ONE
-- announcement, not one per item. Nothing is deleted, and no item's own setting is changed.
-- This only narrows what is shown. No table, column, policy or grant on existing objects changes.

CREATE FUNCTION public.community_vault_open(_owner uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS(SELECT 1 FROM public.vault_settings s WHERE s.user_id = _owner AND s.visibility = 'public') $$;
REVOKE ALL ON FUNCTION public.community_vault_open(uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.community_activity_current(_post public.posts)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF _post.activity_kind IS NULL THEN RETURN true; END IF;
  IF NOT public.community_activity_preference(_post.user_id,_post.activity_kind) THEN RETURN false; END IF;
  CASE _post.activity_kind
    WHEN 'vault_announcement' THEN RETURN public.community_vault_open(_post.user_id) AND EXISTS(SELECT 1 FROM public.vault_cards v WHERE v.user_id=_post.user_id AND v.visibility='public' AND NOT COALESCE(v.is_demo,false) AND NOT COALESCE(v.is_sold,false));
    WHEN 'vault_item' THEN RETURN public.community_vault_open(_post.user_id) AND EXISTS(SELECT 1 FROM public.vault_cards v WHERE v.id=_post.activity_source_id AND v.user_id=_post.user_id AND v.visibility='public' AND NOT COALESCE(v.is_demo,false) AND NOT COALESCE(v.is_sold,false));
    WHEN 'trade' THEN RETURN EXISTS(SELECT 1 FROM public.vault_cards v WHERE v.id=_post.activity_source_id AND v.user_id=_post.user_id AND v.visibility='public' AND v.accept_trades IS TRUE AND v.collection_only IS NOT TRUE AND NOT COALESCE(v.is_demo,false) AND NOT COALESCE(v.is_sold,false));
    WHEN 'show' THEN RETURN EXISTS(SELECT 1 FROM public.scheduled_shows s WHERE s.id=_post.activity_source_id AND s.seller_id=_post.user_id AND s.scheduled_for>now());
    WHEN 'seller' THEN RETURN EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=_post.user_id AND p.is_seller IS TRUE AND p.seller_status='approved' AND NOT COALESCE(p.is_demo,false));
    WHEN 'achievement' THEN RETURN EXISTS(SELECT 1 FROM public.user_achievements u JOIN public.achievements a ON a.id=u.achievement_id WHERE u.id=_post.activity_source_id AND u.user_id=_post.user_id AND NOT COALESCE(a.is_secret,false) AND lower(COALESCE(a.category,''))<>'arena' AND lower(a.slug) NOT LIKE 'arena%');
    WHEN 'merchandise' THEN RETURN EXISTS(SELECT 1 FROM public.listings l WHERE l.id=_post.activity_source_id AND l.seller_id=_post.user_id AND public.community_listing_public(l));
    ELSE RETURN false;
  END CASE;
END $$;

CREATE OR REPLACE FUNCTION public.community_vault_activity() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _public boolean; _trade boolean; _entered boolean; _other boolean;
BEGIN
  IF TG_OP='DELETE' THEN PERFORM public.touch_community_activity(OLD.user_id,OLD.id); RETURN OLD; END IF;
  _public := NEW.visibility='public' AND NOT COALESCE(NEW.is_demo,false) AND NOT COALESCE(NEW.is_sold,false) AND public.community_vault_open(NEW.user_id);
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

-- Opening, closing or reopening the Vault refreshes its announcements. A fault here can never stop the member
-- from changing their Vault setting.
CREATE FUNCTION public.community_vault_setting_activity() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  BEGIN
    UPDATE public.posts SET activity_updated_at = now()
     WHERE user_id = NEW.user_id AND activity_kind IN ('vault_announcement', 'vault_item') AND deleted_at IS NULL;
    IF NEW.visibility = 'public' AND (TG_OP = 'INSERT' OR OLD.visibility IS DISTINCT FROM 'public')
       AND EXISTS(SELECT 1 FROM public.vault_cards v WHERE v.user_id = NEW.user_id AND v.visibility = 'public' AND NOT COALESCE(v.is_demo, false) AND NOT COALESCE(v.is_sold, false)) THEN
      PERFORM public.publish_community_activity(NEW.user_id, 'vault_announcement', NEW.user_id, '{{username}} just made their Vault public!', NULL);
    END IF;
  EXCEPTION WHEN OTHERS THEN NULL; END;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.community_vault_setting_activity() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER community_vault_setting_activity AFTER INSERT OR UPDATE OF visibility ON public.vault_settings
  FOR EACH ROW EXECUTE FUNCTION public.community_vault_setting_activity();
