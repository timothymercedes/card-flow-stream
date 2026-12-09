-- Restore the reviewed live-source checks after a recovery switch-off. No records are changed.
CREATE OR REPLACE FUNCTION public.community_activity_current(_post public.posts)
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
ALTER TABLE public.vault_cards ENABLE TRIGGER community_vault_activity_insert, ENABLE TRIGGER community_vault_activity_update, ENABLE TRIGGER community_vault_activity_delete;
ALTER TABLE public.scheduled_shows ENABLE TRIGGER community_show_activity_insert, ENABLE TRIGGER community_show_activity_update, ENABLE TRIGGER community_show_activity_delete;
ALTER TABLE public.profiles ENABLE TRIGGER community_seller_activity_insert, ENABLE TRIGGER community_seller_activity_update;
ALTER TABLE public.user_achievements ENABLE TRIGGER community_achievement_activity_insert, ENABLE TRIGGER community_achievement_activity_delete;
ALTER TABLE public.achievements ENABLE TRIGGER community_achievement_definition_update, ENABLE TRIGGER community_achievement_definition_delete;
ALTER TABLE public.listings ENABLE TRIGGER community_merchandise_activity_insert, ENABLE TRIGGER community_merchandise_activity_update, ENABLE TRIGGER community_merchandise_activity_delete;
ALTER TABLE public.member_synced_state ENABLE TRIGGER community_activity_preference_changed;
