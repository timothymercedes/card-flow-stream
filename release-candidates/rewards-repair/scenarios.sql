\set A '''aaaaaaaa-0000-4000-8000-000000000001'''
\set B '''bbbbbbbb-0000-4000-8000-000000000002'''
\set C '''cccccccc-0000-4000-8000-000000000003'''
\set D '''dddddddd-0000-4000-8000-000000000004'''
CREATE FUNCTION public.has_ach(_u uuid,_slug text) RETURNS text LANGUAGE sql AS $$ SELECT count(*)::text FROM public.user_achievements ua JOIN public.achievements a ON a.id=ua.achievement_id WHERE ua.user_id=_u AND a.slug=_slug $$;
CREATE FUNCTION public.xp_of(_u uuid) RETURNS text LANGUAGE sql AS $$ SELECT coalesce((SELECT lifetime_xp FROM public.user_progression WHERE user_id=_u),0)::text $$;
CREATE FUNCTION public.quest_of(_u uuid,_slug text) RETURNS text LANGUAGE sql AS $$ SELECT coalesce((SELECT progress||':'||(completed_at IS NOT NULL) FROM public.user_quest_progress WHERE user_id=_u AND quest_slug=_slug),'none') $$;

-- Browsers cannot grant themselves rewards.
SELECT public.t('member cannot grant XP to anyone','authenticated','bbbbbbbb-0000-4000-8000-000000000002',$$select public.reward_grant_xp('bbbbbbbb-0000-4000-8000-000000000002',9999,'x')::text$$,'ERROR: permission denied for function reward_grant_xp');
SELECT public.t('member cannot advance a quest directly','authenticated','bbbbbbbb-0000-4000-8000-000000000002',$$select public.reward_bump_quest('bbbbbbbb-0000-4000-8000-000000000002','weekly_purchase',1)::text$$,'ERROR: permission denied for function reward_bump_quest');
SELECT public.t('member cannot unlock an achievement directly','authenticated','bbbbbbbb-0000-4000-8000-000000000002',$$select public.unlock_achievement('bbbbbbbb-0000-4000-8000-000000000002','bid_100')::text$$,'ERROR: permission denied for function unlock_achievement');
SELECT public.t('visitor cannot grant XP','anon',NULL,$$select public.reward_grant_xp('bbbbbbbb-0000-4000-8000-000000000002',9999,'x')::text$$,'ERROR: permission denied for function reward_grant_xp');

-- Daily login: same XP as before, plus the Show up quest, once a day.
SELECT public.t('first daily login gives the unchanged 35 XP','authenticated','bbbbbbbb-0000-4000-8000-000000000002',$$select streak||':'||xp_awarded||':'||already_claimed from public.claim_daily_login()$$,'1:35:false');
SELECT public.t('Show up quest completes with the login','postgres',NULL,$$select public.quest_of('bbbbbbbb-0000-4000-8000-000000000002','daily_login')$$,'1:true');
SELECT public.t('login XP 35 plus quest 25','postgres',NULL,$$select public.xp_of('bbbbbbbb-0000-4000-8000-000000000002')$$,'60');
SELECT public.t('second login the same day gives nothing','authenticated','bbbbbbbb-0000-4000-8000-000000000002',$$select streak||':'||xp_awarded||':'||already_claimed from public.claim_daily_login()$$,'1:0:true');
SELECT public.t('no XP was added by the repeat','postgres',NULL,$$select public.xp_of('bbbbbbbb-0000-4000-8000-000000000002')$$,'60');
INSERT INTO public.user_progression(user_id,last_login_date,login_streak,longest_login_streak) VALUES (:C,CURRENT_DATE-1,6,6);
SELECT public.t('seventh day in a row keeps the streak rule','authenticated','cccccccc-0000-4000-8000-000000000003',$$select streak||':'||xp_awarded from public.claim_daily_login()$$,'7:95');
SELECT public.t('7 day streak achievement is earned','postgres',NULL,$$select public.has_ach('cccccccc-0000-4000-8000-000000000003','streak_7')||public.has_ach('cccccccc-0000-4000-8000-000000000003','streak_30')$$,'10');
SELECT public.t('streak member XP = 95 login + 25 quest + 200 achievement','postgres',NULL,$$select public.xp_of('cccccccc-0000-4000-8000-000000000003')$$,'320');

-- Bids.
SELECT public.t('own bid is saved','postgres','bbbbbbbb-0000-4000-8000-000000000002',$$with i as (insert into public.live_bids(stream_id,bidder_id,amount) values ('11111111-0000-4000-8000-000000000001','bbbbbbbb-0000-4000-8000-000000000002',1),('11111111-0000-4000-8000-000000000001','bbbbbbbb-0000-4000-8000-000000000002',2) returning 1) select count(*)::text from i$$,'2');
SELECT public.t('two bids: quest 2 of 3, not complete','postgres',NULL,$$select public.quest_of('bbbbbbbb-0000-4000-8000-000000000002','daily_bid')$$,'2:false');
SELECT public.t('first bid achievement earned once','postgres',NULL,$$select public.has_ach('bbbbbbbb-0000-4000-8000-000000000002','first_bid')$$,'1');
SELECT public.t('third bid is saved','postgres','bbbbbbbb-0000-4000-8000-000000000002',$$with i as (insert into public.live_bids(stream_id,bidder_id,amount) values ('11111111-0000-4000-8000-000000000001','bbbbbbbb-0000-4000-8000-000000000002',3) returning 1) select count(*)::text from i$$,'1');
SELECT public.t('Throw a bid quest completes at three','postgres',NULL,$$select public.quest_of('bbbbbbbb-0000-4000-8000-000000000002','daily_bid')$$,'3:true');
SELECT public.t('XP = 60 + 3 bids x 2 + first bid 50 + quest 75','postgres',NULL,$$select public.xp_of('bbbbbbbb-0000-4000-8000-000000000002')$$,'191');
SELECT public.t('a bid recorded for someone else earns that member nothing','postgres','aaaaaaaa-0000-4000-8000-000000000001',$$with i as (insert into public.live_bids(stream_id,bidder_id,amount) values ('11111111-0000-4000-8000-000000000001','dddddddd-0000-4000-8000-000000000004',4) returning 1) select public.xp_of('dddddddd-0000-4000-8000-000000000004') from i$$,'0');

-- Bidding streaks could not be saved at all before the repair.
SELECT public.t('bidding streak of 5 is saved and earns its achievement','postgres',NULL,$$with i as (insert into public.user_combo_streaks(user_id,stream_id,combo_count,best_combo,last_bid_at) values ('bbbbbbbb-0000-4000-8000-000000000002','11111111-0000-4000-8000-000000000001',5,5,now()) returning 1) select count(*)::text from i$$,'1');
SELECT public.t('combo 5 earned, combo 10 not','postgres',NULL,$$select public.has_ach('bbbbbbbb-0000-4000-8000-000000000002','combo_5')||public.has_ach('bbbbbbbb-0000-4000-8000-000000000002','combo_10')$$,'10');

-- Watching a show.
SELECT public.t('viewer joins a show','postgres',NULL,$$with i as (insert into public.live_stream_presence(stream_id,user_id,username) values ('11111111-0000-4000-8000-000000000001','bbbbbbbb-0000-4000-8000-000000000002','rewardbuyer') returning 1) select count(*)::text from i$$,'1');
SELECT public.t('Catch a show quest completes','postgres',NULL,$$select public.quest_of('bbbbbbbb-0000-4000-8000-000000000002','daily_watch')$$,'1:true');
SELECT public.t('host in their own show','postgres',NULL,$$with i as (insert into public.live_stream_presence(stream_id,user_id,username) values ('11111111-0000-4000-8000-000000000001','aaaaaaaa-0000-4000-8000-000000000001','rewardseller') returning 1) select public.quest_of('aaaaaaaa-0000-4000-8000-000000000001','daily_watch') from i$$,'none');
SELECT public.t('no supporter badge without following','postgres',NULL,$$select public.has_ach('bbbbbbbb-0000-4000-8000-000000000002','live_supporter')$$,'0');

-- Following.
SELECT public.t('first follow','postgres',NULL,$$with i as (insert into public.follows(follower_id,followee_id,notify_on_live) values ('bbbbbbbb-0000-4000-8000-000000000002','aaaaaaaa-0000-4000-8000-000000000001',true) returning 1) select count(*)::text from i$$,'1');
SELECT public.t('second follow','postgres',NULL,$$with i as (insert into public.follows(follower_id,followee_id) values ('bbbbbbbb-0000-4000-8000-000000000002','cccccccc-0000-4000-8000-000000000003') returning 1) select count(*)::text from i$$,'1');
SELECT public.t('first follow achievement earned exactly once','postgres',NULL,$$select public.has_ach('bbbbbbbb-0000-4000-8000-000000000002','first_follow')||':'||(select count(*) from public.xp_events where user_id='bbbbbbbb-0000-4000-8000-000000000002' and reason='achievement:first_follow')$$,'1:1');
DELETE FROM public.live_stream_presence WHERE user_id=:B;
SELECT public.t('rejoining a followed seller with alerts on','postgres',NULL,$$with i as (insert into public.live_stream_presence(stream_id,user_id,username) values ('11111111-0000-4000-8000-000000000001','bbbbbbbb-0000-4000-8000-000000000002','rewardbuyer') returning 1) select public.has_ach('bbbbbbbb-0000-4000-8000-000000000002','live_supporter') from i$$,'0');
SELECT public.t('Live Supporter earned; watch quest stays at its target with one XP grant','postgres',NULL,$$select public.has_ach('bbbbbbbb-0000-4000-8000-000000000002','live_supporter')||':'||public.quest_of('bbbbbbbb-0000-4000-8000-000000000002','daily_watch')||':'||(select count(*) from public.xp_events where user_id='bbbbbbbb-0000-4000-8000-000000000002' and reason='quest:daily_watch')$$,'1:1:true:1');

-- Stories.
SELECT public.t('first story','postgres',NULL,$$with i as (insert into public.stories(user_id,username,image_url) values ('cccccccc-0000-4000-8000-000000000003','rewardthird','https://example.test/a.jpg'),('cccccccc-0000-4000-8000-000000000003','rewardthird','https://example.test/b.jpg') returning 1) select count(*)::text from i$$,'2');
SELECT public.t('first story achievement earned once','postgres',NULL,$$select public.has_ach('cccccccc-0000-4000-8000-000000000003','first_story')$$,'1');

-- Trades.
UPDATE public.trades SET status='completed', completed_at=now() WHERE id='33333333-0000-4000-8000-000000000001';
UPDATE public.trades SET status='completed' WHERE id='33333333-0000-4000-8000-000000000001';
SELECT public.t('both trade partners earn First Trade once','postgres',NULL,$$select public.has_ach('bbbbbbbb-0000-4000-8000-000000000002','first_trade')||public.has_ach('cccccccc-0000-4000-8000-000000000003','first_trade')||public.has_ach('bbbbbbbb-0000-4000-8000-000000000002','trade_master')$$,'110');

-- Orders: only real payment counts.
SELECT public.t('unpaid orders earn nothing','postgres',NULL,$$select public.quest_of('cccccccc-0000-4000-8000-000000000003','weekly_purchase')||public.has_ach('aaaaaaaa-0000-4000-8000-000000000001','first_sale')$$,'none0');
UPDATE public.orders SET status='shipped' WHERE id='22222222-0000-4000-8000-000000000002';
SELECT public.t('an unpaid status change earns nothing','postgres',NULL,$$select public.quest_of('cccccccc-0000-4000-8000-000000000003','weekly_purchase')$$,'none');
UPDATE public.orders SET paid_at=now(), payment_status='paid' WHERE id='22222222-0000-4000-8000-000000000002';
SELECT public.t('paid Marketplace order: weekly quest and first sale, no auction win','postgres',NULL,$$select public.quest_of('cccccccc-0000-4000-8000-000000000003','weekly_purchase')||public.has_ach('aaaaaaaa-0000-4000-8000-000000000001','first_sale')||public.has_ach('cccccccc-0000-4000-8000-000000000003','first_win')$$,'1:true10');
UPDATE public.orders SET paid_at=now() WHERE id='22222222-0000-4000-8000-000000000002';
SELECT public.t('a payment confirmation replay grants nothing more','postgres',NULL,$$select (select count(*) from public.xp_events where user_id='cccccccc-0000-4000-8000-000000000003' and reason='quest:weekly_purchase')||':'||(select count(*) from public.xp_events where user_id='aaaaaaaa-0000-4000-8000-000000000001' and reason='achievement:first_sale')$$,'1:1');
UPDATE public.orders SET paid_at=now(), payment_status='paid' WHERE id='22222222-0000-4000-8000-000000000001';
SELECT public.t('paid show order: First Pull for the winner','postgres',NULL,$$select public.has_ach('bbbbbbbb-0000-4000-8000-000000000002','first_win')||public.has_ach('bbbbbbbb-0000-4000-8000-000000000002','win_10')||public.quest_of('bbbbbbbb-0000-4000-8000-000000000002','weekly_purchase')$$,'101:true');
UPDATE public.orders SET paid_at=now() WHERE id='22222222-0000-4000-8000-000000000003';
SELECT public.t('a giveaway prize is not a purchase or a win','postgres',NULL,$$select public.quest_of('dddddddd-0000-4000-8000-000000000004','weekly_purchase')||public.has_ach('dddddddd-0000-4000-8000-000000000004','first_win')$$,'none0');

-- Package scans were refused entirely before the repair.
SELECT public.t('unmatched scan is saved and earns nothing','postgres',NULL,$$with i as (insert into public.shipping_scans(scanned_by,code,kind,result) values ('aaaaaaaa-0000-4000-8000-000000000001','X1','package','unmatched') returning 1) select count(*)||public.has_ach('aaaaaaaa-0000-4000-8000-000000000001','ship_first') from i$$,'10');
SELECT public.t('matched scan is saved','postgres',NULL,$$with i as (insert into public.shipping_scans(order_id,scanned_by,code,kind,result) values ('22222222-0000-4000-8000-000000000002','aaaaaaaa-0000-4000-8000-000000000001','X2','package','matched'),('22222222-0000-4000-8000-000000000002','aaaaaaaa-0000-4000-8000-000000000001','X2','package','matched') returning 1) select count(*)::text from i$$,'2');
SELECT public.t('First shipment earned once; scanning one order twice is one shipment','postgres',NULL,$$select public.has_ach('aaaaaaaa-0000-4000-8000-000000000001','ship_first')||public.has_ach('aaaaaaaa-0000-4000-8000-000000000001','ship_10')$$,'10');

-- Level 10.
SELECT public.t('service grants XP up to level 10','service_role',NULL,$$select public.reward_grant_xp('dddddddd-0000-4000-8000-000000000004',8100,'rehearsal')::text$$,'');
SELECT public.t('level 10 achievement earned with its XP','postgres',NULL,$$select level||':'||lifetime_xp||':'||public.has_ach('dddddddd-0000-4000-8000-000000000004','level_10') from public.user_progression where user_id='dddddddd-0000-4000-8000-000000000004'$$,'10:8600:1');
SELECT public.t('zero or negative XP is ignored','service_role',NULL,$$select public.reward_grant_xp('dddddddd-0000-4000-8000-000000000004',-500,'x')::text||public.xp_of('dddddddd-0000-4000-8000-000000000004')$$,'8600');

-- Every member's lifetime XP equals the sum of their recorded XP events.
SELECT public.t('lifetime XP always equals the XP history','postgres',NULL,$$select count(*)::text from public.user_progression p where p.lifetime_xp <> coalesce((select sum(amount) from public.xp_events e where e.user_id=p.user_id),0)$$,'0');
SELECT public.t('current XP equals lifetime XP (nothing was deducted)','postgres',NULL,$$select count(*)::text from public.user_progression where xp<>lifetime_xp$$,'0');
SELECT public.t('levels follow the unchanged level rule','postgres',NULL,$$select count(*)::text from public.user_progression where level<>public.xp_to_level(xp)$$,'0');

-- A reward fault can never block the member's action.
ALTER TABLE public.achievements RENAME TO achievements_hidden;
SELECT public.t('follow is saved even when rewards are broken','postgres',NULL,$$with i as (insert into public.follows(follower_id,followee_id) values ('dddddddd-0000-4000-8000-000000000004','aaaaaaaa-0000-4000-8000-000000000001') returning 1) select count(*)::text from i$$,'1');
SELECT public.t('scan is saved even when rewards are broken','postgres',NULL,$$with i as (insert into public.shipping_scans(order_id,scanned_by,code,kind,result) values ('22222222-0000-4000-8000-000000000001','aaaaaaaa-0000-4000-8000-000000000001','X3','package','matched') returning 1) select count(*)::text from i$$,'1');
ALTER TABLE public.user_quest_progress RENAME TO uqp_hidden;
SELECT public.t('payment is stamped even when rewards are broken','postgres',NULL,$$with u as (update public.orders set paid_at=null where id='22222222-0000-4000-8000-000000000001' returning 1), v as (select 1) select count(*)::text from u$$,'1');
UPDATE public.orders SET paid_at=now() WHERE id='22222222-0000-4000-8000-000000000001';
SELECT public.t('the order is paid','postgres',NULL,$$select (paid_at is not null)::text from public.orders where id='22222222-0000-4000-8000-000000000001'$$,'true');
SELECT public.t('login still works when quests are broken','authenticated','dddddddd-0000-4000-8000-000000000004',$$select streak||':'||xp_awarded from public.claim_daily_login()$$,'1:35');
ALTER TABLE public.uqp_hidden RENAME TO user_quest_progress;
ALTER TABLE public.achievements_hidden RENAME TO achievements;
