-- Throwaway records only. Existing ordinary post proves the candidate leaves normal Community posting intact.
INSERT INTO auth.users(id,email) VALUES
 ('aaaaaaaa-0000-4000-8000-000000000001','owner@activity.test'),
 ('bbbbbbbb-0000-4000-8000-000000000002','viewer@activity.test');
INSERT INTO public.profiles(id,username,is_seller,seller_status,is_demo) VALUES
 ('aaaaaaaa-0000-4000-8000-000000000001','activityowner',false,'none',false),
 ('bbbbbbbb-0000-4000-8000-000000000002','activityviewer',false,'none',false);
INSERT INTO public.posts(id,user_id,username,caption,visibility,moderation_status) VALUES
 ('10000000-0000-4000-8000-000000000001','aaaaaaaa-0000-4000-8000-000000000001','activityowner','Existing ordinary post','public','approved');
INSERT INTO public.achievements(id,slug,title,description,icon,category,xp_reward,threshold,is_secret,sort_order) VALUES
 ('20000000-0000-4000-8000-000000000001','first_public','First Public Find','A public achievement','star','collector',10,1,false,1),
 ('20000000-0000-4000-8000-000000000002','secret_find','Secret Find','A secret achievement','lock','collector',10,1,true,2),
 ('20000000-0000-4000-8000-000000000003','arena_old','Retired Arena','Retired history','archive','arena',10,1,false,3);
