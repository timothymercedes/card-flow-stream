-- REHEARSAL-ONLY destructive rollback. Production uses recovery.sql because real records must survive.
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM public.posts WHERE activity_kind IS NOT NULL)
    OR EXISTS(SELECT 1 FROM public.member_synced_state WHERE kind='activity' AND payload ? 'communityActivity') THEN
    RAISE EXCEPTION 'Community activity records exist: use recovery.sql';
  END IF;
END $$;
CREATE OR REPLACE FUNCTION public.social_post_visible(_post uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT EXISTS(SELECT 1 FROM public.posts p WHERE p.id=_post AND p.deleted_at IS NULL AND (p.user_id=auth.uid() OR (p.moderation_status='approved' AND public.social_audience_visible(p.user_id,p.visibility)))) $function$;
REVOKE ALL ON FUNCTION public.social_post_visible(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.social_post_visible(uuid) TO anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.social_post_interactable(_post uuid,_comment boolean DEFAULT false)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT auth.uid() IS NOT NULL AND EXISTS(SELECT 1 FROM public.posts p WHERE p.id=_post AND p.moderation_status='approved' AND public.social_audience_visible(p.user_id,p.visibility) AND (NOT _comment OR p.allow_comments)) $function$;
REVOKE ALL ON FUNCTION public.social_post_interactable(uuid,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.social_post_interactable(uuid,boolean) TO authenticated,service_role;
DROP TRIGGER posts_guard_community_activity ON public.posts;
DROP TRIGGER community_vault_activity_insert ON public.vault_cards;
DROP TRIGGER community_vault_activity_update ON public.vault_cards;
DROP TRIGGER community_vault_activity_delete ON public.vault_cards;
DROP TRIGGER community_show_activity_insert ON public.scheduled_shows;
DROP TRIGGER community_show_activity_update ON public.scheduled_shows;
DROP TRIGGER community_show_activity_delete ON public.scheduled_shows;
DROP TRIGGER community_seller_activity_insert ON public.profiles;
DROP TRIGGER community_seller_activity_update ON public.profiles;
DROP TRIGGER community_achievement_activity_insert ON public.user_achievements;
DROP TRIGGER community_achievement_activity_delete ON public.user_achievements;
DROP TRIGGER community_achievement_definition_update ON public.achievements;
DROP TRIGGER community_achievement_definition_delete ON public.achievements;
DROP TRIGGER community_merchandise_activity_insert ON public.listings;
DROP TRIGGER community_merchandise_activity_update ON public.listings;
DROP TRIGGER community_merchandise_activity_delete ON public.listings;
DROP TRIGGER community_activity_preference_changed ON public.member_synced_state;
DROP FUNCTION public.guard_community_activity_post();
DROP FUNCTION public.community_vault_activity();
DROP FUNCTION public.community_show_activity();
DROP FUNCTION public.community_seller_activity();
DROP FUNCTION public.community_achievement_activity();
DROP FUNCTION public.community_achievement_definition_activity();
DROP FUNCTION public.community_merchandise_activity();
DROP FUNCTION public.community_activity_preference_changed();
DROP FUNCTION public.touch_community_activity(uuid,uuid);
DROP FUNCTION public.publish_community_activity(uuid,text,uuid,text,text);
DROP FUNCTION public.community_activity_current(public.posts);
DROP FUNCTION public.community_listing_public(public.listings);
DROP FUNCTION public.community_activity_preference(uuid,text);
ALTER TABLE public.posts DROP COLUMN activity_kind, DROP COLUMN activity_source_id, DROP COLUMN activity_href, DROP COLUMN activity_updated_at;
