SET session_replication_role = replica;
INSERT INTO auth.users(id,email) SELECT id, username||'@example.test' FROM (VALUES
 ('00000000-0000-0000-0000-000000000005'::uuid,'approvedseller'::text),
 ('00000000-0000-0000-0000-000000000006','ordinarymember'),
 ('00000000-0000-0000-0000-000000000007','unapprovedseller'),
 ('00000000-0000-0000-0000-000000000008','otherseller'),
 ('00000000-0000-0000-0000-000000000009','owneraccount'),
 ('00000000-0000-0000-0000-000000000010','adminaccount')) x(id,username);
INSERT INTO public.profiles(id,username,is_seller,seller_status,is_demo) VALUES
 ('00000000-0000-0000-0000-000000000005','approvedseller',true,'approved',false),
 ('00000000-0000-0000-0000-000000000006','ordinarymember',false,'none',false),
 ('00000000-0000-0000-0000-000000000007','unapprovedseller',true,'pending',false),
 ('00000000-0000-0000-0000-000000000008','otherseller',true,'approved',false),
 ('00000000-0000-0000-0000-000000000009','owneraccount',true,'approved',false),
 ('00000000-0000-0000-0000-000000000010','adminaccount',true,'approved',false);
INSERT INTO public.user_roles(user_id,role) VALUES
 ('00000000-0000-0000-0000-000000000009','owner'),('00000000-0000-0000-0000-000000000010','admin');
INSERT INTO public.live_streams(id,seller_id,title,status,is_private,is_demo,mode,stream_type,promotion_active_until,promotion_score,total_promoted_amount) VALUES
 ('00000000-0000-0000-0000-000000001001','00000000-0000-0000-0000-000000000005','First show','live',false,false,'auction','auction',now()+interval '2 hours',10,20),
 ('00000000-0000-0000-0000-000000001002','00000000-0000-0000-0000-000000000005','Second show','live',false,false,'auction','auction',NULL,0,0),
 ('00000000-0000-0000-0000-000000001003','00000000-0000-0000-0000-000000000005','Third show','live',false,false,'auction','auction',NULL,0,0),
 ('00000000-0000-0000-0000-000000001004','00000000-0000-0000-0000-000000000007','Unapproved show','live',false,false,'auction','auction',NULL,0,0),
 ('00000000-0000-0000-0000-000000001005','00000000-0000-0000-0000-000000000005','Scheduled show','scheduled',false,false,'auction','auction',NULL,0,0),
 ('00000000-0000-0000-0000-000000001006','00000000-0000-0000-0000-000000000005','Private show','live',true,false,'auction','auction',NULL,0,0),
 ('00000000-0000-0000-0000-000000001007','00000000-0000-0000-0000-000000000005','Demo show','live',false,true,'auction','auction',NULL,0,0),
 ('00000000-0000-0000-0000-000000001008','00000000-0000-0000-0000-000000000008','Unused allowance show','live',false,false,'auction','auction',NULL,0,0);
RESET session_replication_role;
