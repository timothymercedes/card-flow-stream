CREATE FUNCTION public.only_prize(_slug text) RETURNS void LANGUAGE sql AS $$ UPDATE public.crate_rewards SET is_active = (slug = _slug) $$;
CREATE FUNCTION public.xp_of(_u uuid) RETURNS text LANGUAGE sql AS $$ SELECT coalesce((SELECT lifetime_xp FROM public.user_progression WHERE user_id=_u),0)::text $$;
SELECT public.t('visitor cannot open a crate','anon',NULL,$$select reward_slug from public.open_daily_crate()$$,'ERROR: permission denied for function open_daily_crate');
-- Member 1: a badge prize, the case that failed before.
SELECT public.only_prize('badge_collector');
SELECT public.t('badge prize opens without an error','authenticated','aaaaaaaa-0000-4000-8000-000000000001',$$select reward_slug||':'||reward_name||':'||kind||':'||rarity||':'||xp_bonus||':'||already_opened||':'||is_new from public.open_daily_crate()$$,(select 'badge_collector:'||name||':badge:common:10:false:true' from public.crate_rewards where slug='badge_collector'));
SELECT public.t('the badge is in the inventory once','postgres',NULL,$$select string_agg(reward_slug||':'||quantity, ',') from public.user_rewards where user_id='aaaaaaaa-0000-4000-8000-000000000001'$$,'badge_collector:1');
SELECT public.t('cooldown and count recorded','postgres',NULL,$$select (last_opened_date=CURRENT_DATE)::text||':'||total_opened from public.user_crate_state where user_id='aaaaaaaa-0000-4000-8000-000000000001'$$,'true:1');
SELECT public.t('reward history holds the opening with its XP','postgres',NULL,$$select string_agg(reason||':'||amount||':'||ref_id, ',') from public.xp_events where user_id='aaaaaaaa-0000-4000-8000-000000000001'$$,'crate:badge_collector:10:'||CURRENT_DATE::text);
SELECT public.t('second opening the same day is refused and shows today''s prize again','authenticated','aaaaaaaa-0000-4000-8000-000000000001',$$select reward_slug||':'||xp_bonus||':'||already_opened||':'||is_new from public.open_daily_crate()$$,'badge_collector:10:true:false');
SELECT public.t('the repeat granted nothing','postgres',NULL,$$select (select count(*) from public.xp_events where user_id='aaaaaaaa-0000-4000-8000-000000000001')||':'||(select quantity from public.user_rewards where user_id='aaaaaaaa-0000-4000-8000-000000000001')||':'||(select total_opened from public.user_crate_state where user_id='aaaaaaaa-0000-4000-8000-000000000001')||':'||public.xp_of('aaaaaaaa-0000-4000-8000-000000000001')$$,'1:1:1:10');
-- Next day: the same badge again is a duplicate, counted, not new.
UPDATE public.user_crate_state SET last_opened_date = CURRENT_DATE - 1 WHERE user_id='aaaaaaaa-0000-4000-8000-000000000001';
UPDATE public.xp_events SET ref_id=(CURRENT_DATE-1)::text WHERE user_id='aaaaaaaa-0000-4000-8000-000000000001';
SELECT public.t('next day opens again; a duplicate is not new','authenticated','aaaaaaaa-0000-4000-8000-000000000001',$$select reward_slug||':'||already_opened||':'||is_new from public.open_daily_crate()$$,'badge_collector:false:false');
SELECT public.t('duplicate counted, opened twice in total','postgres',NULL,$$select (select quantity from public.user_rewards where user_id='aaaaaaaa-0000-4000-8000-000000000001')||':'||(select total_opened from public.user_crate_state where user_id='aaaaaaaa-0000-4000-8000-000000000001')$$,'2:2');
-- Each other kind.
SELECT public.only_prize('title_whale');
SELECT public.t('title prize','authenticated','aaaaaaaa-0000-4000-8000-000000000002',$$select reward_slug||':'||kind||':'||value||':'||xp_bonus||':'||is_new from public.open_daily_crate()$$,'title_whale:title:Vault Whale:40:true');
SELECT public.only_prize('frame_gold');
SELECT public.t('frame prize','authenticated','aaaaaaaa-0000-4000-8000-000000000003',$$select reward_slug||':'||kind||':'||xp_bonus||':'||is_new from public.open_daily_crate()$$,'frame_gold:frame:30:true');
SELECT public.only_prize('theme_sunset');
SELECT public.t('theme prize','authenticated','aaaaaaaa-0000-4000-8000-000000000004',$$select reward_slug||':'||kind||':'||is_new from public.open_daily_crate()$$,'theme_sunset:theme:true');
SELECT public.only_prize('xp_large');
SELECT public.t('XP prize gives its XP and no inventory item','authenticated','aaaaaaaa-0000-4000-8000-000000000005',$$select reward_slug||':'||kind||':'||xp_bonus||':'||is_new from public.open_daily_crate()$$,'xp_large:xp:200:false');
SELECT public.t('XP prize: 200 XP, nothing in inventory','postgres',NULL,$$select public.xp_of('aaaaaaaa-0000-4000-8000-000000000005')||':'||(select count(*) from public.user_rewards where user_id='aaaaaaaa-0000-4000-8000-000000000005')$$,'200:0');
SELECT public.t('a member sees only their own prize on a repeat','authenticated','aaaaaaaa-0000-4000-8000-000000000004',$$select reward_slug||':'||already_opened from public.open_daily_crate()$$,'theme_sunset:true');
-- No prizes configured: nothing is consumed.
UPDATE public.crate_rewards SET is_active=false;
SELECT public.t('no prizes configured is refused','authenticated','aaaaaaaa-0000-4000-8000-000000000006',$$select reward_slug from public.open_daily_crate()$$,'ERROR: No rewards configured');
SELECT public.t('and today''s opening is not used up','postgres',NULL,$$select count(*)::text from public.user_crate_state where user_id='aaaaaaaa-0000-4000-8000-000000000006'$$,'0');
SELECT public.t('lifetime XP equals the XP history','postgres',NULL,$$select count(*)::text from public.user_progression p where p.lifetime_xp <> coalesce((select sum(amount) from public.xp_events e where e.user_id=p.user_id),0)$$,'0');
