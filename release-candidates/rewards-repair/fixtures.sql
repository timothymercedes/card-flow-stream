-- Throwaway members and the live quest and achievement definitions (copied Dec 9 2026).
INSERT INTO auth.users(id,email) VALUES
 ('aaaaaaaa-0000-4000-8000-000000000001','seller@rewards.test'),
 ('bbbbbbbb-0000-4000-8000-000000000002','buyer@rewards.test'),
 ('cccccccc-0000-4000-8000-000000000003','third@rewards.test'),
 ('dddddddd-0000-4000-8000-000000000004','fourth@rewards.test');
INSERT INTO public.profiles(id,username,is_seller,seller_status,is_demo) VALUES
 ('aaaaaaaa-0000-4000-8000-000000000001','rewardseller',true,'approved',false),
 ('bbbbbbbb-0000-4000-8000-000000000002','rewardbuyer',false,'none',false),
 ('cccccccc-0000-4000-8000-000000000003','rewardthird',false,'none',false),
 ('dddddddd-0000-4000-8000-000000000004','rewardfourth',false,'none',false);
INSERT INTO public.live_streams(id,seller_id,title) VALUES ('11111111-0000-4000-8000-000000000001','aaaaaaaa-0000-4000-8000-000000000001','Rehearsal show');
INSERT INTO public.orders(id,buyer_id,seller_id,title,amount,ship_name,ship_address,ship_city,ship_zip,stream_id) VALUES
 ('22222222-0000-4000-8000-000000000001','bbbbbbbb-0000-4000-8000-000000000002','aaaaaaaa-0000-4000-8000-000000000001','Show win',10,'B','1 St','City','00000','11111111-0000-4000-8000-000000000001'),
 ('22222222-0000-4000-8000-000000000002','cccccccc-0000-4000-8000-000000000003','aaaaaaaa-0000-4000-8000-000000000001','Market buy',10,'C','1 St','City','00000',NULL);
INSERT INTO public.orders(id,buyer_id,seller_id,title,amount,ship_name,ship_address,ship_city,ship_zip,stream_id,is_giveaway) VALUES
 ('22222222-0000-4000-8000-000000000003','dddddddd-0000-4000-8000-000000000004','aaaaaaaa-0000-4000-8000-000000000001','Giveaway',0,'D','1 St','City','00000','11111111-0000-4000-8000-000000000001',true);
INSERT INTO public.trades(id,from_user,to_user,status) VALUES ('33333333-0000-4000-8000-000000000001','bbbbbbbb-0000-4000-8000-000000000002','cccccccc-0000-4000-8000-000000000003','delivered');
INSERT INTO public.daily_quests(slug,title,description,xp_reward,target,kind,is_active,sort_order) VALUES ('daily_login','Show up','Log in today.',25,1,'daily',true,10);
INSERT INTO public.daily_quests(slug,title,description,xp_reward,target,kind,is_active,sort_order) VALUES ('daily_watch','Catch a show','Watch a live stream.',50,1,'daily',true,20);
INSERT INTO public.daily_quests(slug,title,description,xp_reward,target,kind,is_active,sort_order) VALUES ('daily_bid','Throw a bid','Place 3 bids.',75,3,'daily',true,30);
INSERT INTO public.daily_quests(slug,title,description,xp_reward,target,kind,is_active,sort_order) VALUES ('weekly_purchase','Pull of the week','Win or buy something.',300,1,'weekly',true,40);
INSERT INTO public.achievements(slug,title,description,icon,category,xp_reward,threshold,is_secret,sort_order) VALUES ('first_bid','First Bid','Place your first live bid.','gavel','bidder',50,1,'f',10);
INSERT INTO public.achievements(slug,title,description,icon,category,xp_reward,threshold,is_secret,sort_order) VALUES ('bid_10','Hammer Time','Place 10 bids.','gavel','bidder',100,10,'f',20);
INSERT INTO public.achievements(slug,title,description,icon,category,xp_reward,threshold,is_secret,sort_order) VALUES ('bid_100','Auction Addict','Place 100 bids.','flame','bidder',500,100,'f',30);
INSERT INTO public.achievements(slug,title,description,icon,category,xp_reward,threshold,is_secret,sort_order) VALUES ('first_win','First Pull','Win your first auction.','trophy','collector',100,1,'f',40);
INSERT INTO public.achievements(slug,title,description,icon,category,xp_reward,threshold,is_secret,sort_order) VALUES ('win_10','Vault Builder','Win 10 auctions.','package','collector',250,10,'f',50);
INSERT INTO public.achievements(slug,title,description,icon,category,xp_reward,threshold,is_secret,sort_order) VALUES ('first_sale','Open for Business','Make your first sale.','store','seller',100,1,'f',60);
INSERT INTO public.achievements(slug,title,description,icon,category,xp_reward,threshold,is_secret,sort_order) VALUES ('sale_25','Trusted Seller','Complete 25 sales.','badge','seller',500,25,'f',70);
INSERT INTO public.achievements(slug,title,description,icon,category,xp_reward,threshold,is_secret,sort_order) VALUES ('streak_7','Week Warrior','Log in 7 days in a row.','flame','streak',200,7,'f',80);
INSERT INTO public.achievements(slug,title,description,icon,category,xp_reward,threshold,is_secret,sort_order) VALUES ('streak_30','Hall of Famer','Log in 30 days in a row.','crown','streak',1000,30,'f',90);
INSERT INTO public.achievements(slug,title,description,icon,category,xp_reward,threshold,is_secret,sort_order) VALUES ('first_follow','New Friend','Follow your first seller.','heart','social',25,1,'f',100);
INSERT INTO public.achievements(slug,title,description,icon,category,xp_reward,threshold,is_secret,sort_order) VALUES ('first_story','Show Off','Post your first story.','sparkles','social',50,1,'f',110);
INSERT INTO public.achievements(slug,title,description,icon,category,xp_reward,threshold,is_secret,sort_order) VALUES ('level_10','Rising Star','Reach level 10.','star','progress',500,10,'f',120);
INSERT INTO public.achievements(slug,title,description,icon,category,xp_reward,threshold,is_secret,sort_order) VALUES ('combo_5','Combo Starter','Hit a 5x bid combo streak','flame','engagement',50,NULL,'f',0);
INSERT INTO public.achievements(slug,title,description,icon,category,xp_reward,threshold,is_secret,sort_order) VALUES ('combo_10','Combo Pro','Hit a 10x bid combo streak','flame','engagement',150,NULL,'f',0);
INSERT INTO public.achievements(slug,title,description,icon,category,xp_reward,threshold,is_secret,sort_order) VALUES ('combo_25','Combo Legend','Hit a 25x bid combo streak','flame','engagement',500,NULL,'f',0);
INSERT INTO public.achievements(slug,title,description,icon,category,xp_reward,threshold,is_secret,sort_order) VALUES ('ship_first','First Package Out','Scan your first package for shipping','package','seller',50,NULL,'f',0);
INSERT INTO public.achievements(slug,title,description,icon,category,xp_reward,threshold,is_secret,sort_order) VALUES ('ship_10','Shipping Apprentice','Pack 10 orders','package','seller',150,NULL,'f',0);
INSERT INTO public.achievements(slug,title,description,icon,category,xp_reward,threshold,is_secret,sort_order) VALUES ('ship_50','Shipping Pro','Pack 50 orders','truck','seller',400,NULL,'f',0);
INSERT INTO public.achievements(slug,title,description,icon,category,xp_reward,threshold,is_secret,sort_order) VALUES ('ship_250','Logistics Legend','Pack 250 orders','truck','seller',1500,NULL,'f',0);
INSERT INTO public.achievements(slug,title,description,icon,category,xp_reward,threshold,is_secret,sort_order) VALUES ('live_supporter','Live Supporter','Get notified and join a favorite seller live','bell','social',25,NULL,'f',0);
INSERT INTO public.achievements(slug,title,description,icon,category,xp_reward,threshold,is_secret,sort_order) VALUES ('first_trade','First Trade','Complete your first trade','repeat','trading',100,1,'f',50);
INSERT INTO public.achievements(slug,title,description,icon,category,xp_reward,threshold,is_secret,sort_order) VALUES ('trade_master','Trade Master','Complete 25 trades','repeat','trading',500,25,'f',51);
