CREATE OR REPLACE FUNCTION public.touch_community_activity(_owner uuid,_source uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$
  UPDATE public.posts SET activity_updated_at=now() WHERE activity_kind IS NOT NULL AND deleted_at IS NULL
    AND (activity_source_id=_source OR (activity_kind='vault_announcement' AND user_id=_owner));
$$;
REVOKE ALL ON FUNCTION public.touch_community_activity(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.community_achievement_definition_activity() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  UPDATE public.posts p SET activity_updated_at=now() FROM public.user_achievements u
    WHERE p.activity_kind='achievement' AND p.activity_source_id=u.id AND u.achievement_id=OLD.id AND p.deleted_at IS NULL;
  RETURN COALESCE(NEW,OLD);
END $$;
REVOKE ALL ON FUNCTION public.community_achievement_definition_activity() FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.community_activity_preference_changed() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF COALESCE(NEW.kind,OLD.kind)='activity' AND COALESCE(NEW.payload,OLD.payload) ? 'communityActivity' THEN
    UPDATE public.posts SET activity_updated_at=now() WHERE user_id=COALESCE(NEW.user_id,OLD.user_id) AND activity_kind IS NOT NULL AND deleted_at IS NULL;
  END IF;
  RETURN COALESCE(NEW,OLD);
END $$;
REVOKE ALL ON FUNCTION public.community_activity_preference_changed() FROM PUBLIC,anon,authenticated,service_role;