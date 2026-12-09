-- Safe switch-off: no post, preference, source record, comment or reaction is deleted or changed.
CREATE OR REPLACE FUNCTION public.community_activity_current(_post public.posts)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT _post.activity_kind IS NULL $$;
ALTER TABLE public.vault_cards DISABLE TRIGGER community_vault_activity_insert, DISABLE TRIGGER community_vault_activity_update, DISABLE TRIGGER community_vault_activity_delete;
ALTER TABLE public.scheduled_shows DISABLE TRIGGER community_show_activity_insert, DISABLE TRIGGER community_show_activity_update, DISABLE TRIGGER community_show_activity_delete;
ALTER TABLE public.profiles DISABLE TRIGGER community_seller_activity_insert, DISABLE TRIGGER community_seller_activity_update;
ALTER TABLE public.user_achievements DISABLE TRIGGER community_achievement_activity_insert, DISABLE TRIGGER community_achievement_activity_delete;
ALTER TABLE public.achievements DISABLE TRIGGER community_achievement_definition_update, DISABLE TRIGGER community_achievement_definition_delete;
ALTER TABLE public.listings DISABLE TRIGGER community_merchandise_activity_insert, DISABLE TRIGGER community_merchandise_activity_update, DISABLE TRIGGER community_merchandise_activity_delete;
ALTER TABLE public.member_synced_state DISABLE TRIGGER community_activity_preference_changed;
-- The post-field guard stays enabled. Existing automatic posts are hidden from other people and cannot interact.
