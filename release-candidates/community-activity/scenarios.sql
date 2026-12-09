-- Exact role-based assertions. Source records are changed only on this throwaway database.
INSERT INTO public.vault_cards(id,user_id,name,image_url,category,visibility,is_demo,is_sold,accept_trades,collection_only,estimated_value,purchase_price) VALUES
 ('30000000-0000-4000-8000-000000000001','aaaaaaaa-0000-4000-8000-000000000001','Public Vintage Camera','https://images.test/camera.jpg','photography','public',false,false,false,false,999,500);
SELECT public.t('first public Vault item makes one announcement and one item post','anon',NULL,'select count(*) from public.posts where activity_kind in (''vault_announcement'',''vault_item'')','2');
SELECT public.t('Vault announcement uses the member name and direct public destination','anon',NULL,'select caption||''|''||activity_href from public.posts where activity_kind=''vault_announcement''','@activityowner just made their Vault public!|/vault/discover?owner=activityowner');
SELECT public.t('Vault item preview links to that exact public item','anon',NULL,'select activity_href from public.posts where activity_kind=''vault_item''','/vault/discover?owner=activityowner&item=30000000-0000-4000-8000-000000000001');
SELECT public.t('no private Vault valuation or purchase price enters the post','anon',NULL,'select count(*) from public.posts where activity_kind is not null and (caption like ''%999%'' or caption like ''%500%'')','0');
INSERT INTO public.post_comments(post_id,user_id,username,content) SELECT id,'bbbbbbbb-0000-4000-8000-000000000002','activityviewer','Nice public find' FROM public.posts WHERE activity_kind='vault_item';
SELECT public.t('second member comment is stored under the automatic post','authenticated','bbbbbbbb-0000-4000-8000-000000000002','select count(*) from public.post_comments c join public.posts p on p.id=c.post_id where p.activity_kind=''vault_item'' and c.user_id=auth.uid()','1');
SELECT public.t('second member can react to visible automatic activity','authenticated','bbbbbbbb-0000-4000-8000-000000000002','insert into public.post_reactions(post_id,user_id,reaction) select id,''bbbbbbbb-0000-4000-8000-000000000002'',''love'' from public.posts where activity_kind=''vault_item'' returning reaction','love');
CREATE TEMP TABLE activity_clock AS SELECT activity_updated_at AS was FROM public.posts WHERE activity_kind='vault_item';
UPDATE public.vault_cards SET visibility='private' WHERE id='30000000-0000-4000-8000-000000000001';
SELECT public.t('private Vault immediately hides both activity posts from a visitor','anon',NULL,'select count(*) from public.posts where activity_kind in (''vault_announcement'',''vault_item'')','0');
SELECT public.t('owner can still manage the hidden automatic posts','authenticated','aaaaaaaa-0000-4000-8000-000000000001','select count(*) from public.posts where activity_kind in (''vault_announcement'',''vault_item'') and user_id=auth.uid()','2');
SELECT public.t('privacy change touches the post to revoke cached feed cards','postgres',NULL,'select (select activity_updated_at from public.posts where activity_kind=''vault_item'')>(select was from activity_clock)','true');
SELECT public.t('private parent comments are no longer readable','anon',NULL,'select count(*) from public.post_comments where content=''Nice public find''','0');
SELECT public.t('private parent reactions are no longer readable','anon',NULL,'select count(*) from public.post_reactions','0');
SELECT public.t('private parent refuses a new comment','authenticated','bbbbbbbb-0000-4000-8000-000000000002','insert into public.post_comments(post_id,user_id,username,content) values(coalesce((select id from public.posts where activity_kind=''vault_item''),''30000000-0000-4000-8000-000000000001''),''bbbbbbbb-0000-4000-8000-000000000002'',''activityviewer'',''Should not post'') returning id::text','ERROR: new row violates row-level security policy for table "post_comments"');
UPDATE public.vault_cards SET visibility='public' WHERE id='30000000-0000-4000-8000-000000000001';
SELECT public.t('making the same Vault public again reuses rather than duplicates posts','anon',NULL,'select count(*) from public.posts where activity_kind in (''vault_announcement'',''vault_item'')','2');
SELECT public.t('ordinary member cannot forge an automatic post','authenticated','aaaaaaaa-0000-4000-8000-000000000001','insert into public.posts(user_id,username,caption,activity_kind,activity_source_id,activity_href,activity_updated_at) values(''aaaaaaaa-0000-4000-8000-000000000001'',''activityowner'',''Forged'',''seller'',''aaaaaaaa-0000-4000-8000-000000000001'',''/seller/activityowner'',now()) returning id::text','ERROR: Automatic activity fields require the server');
SELECT public.t('ordinary member cannot replace an automatic destination','authenticated','aaaaaaaa-0000-4000-8000-000000000001','update public.posts set activity_href=''/rewards'' where activity_kind=''vault_item'' returning id::text','ERROR: Automatic activity fields require the server');
SELECT public.t('ordinary member cannot replace an automatic preview','authenticated','aaaaaaaa-0000-4000-8000-000000000001','update public.posts set image_url=''https://images.test/fake.jpg'' where activity_kind=''vault_item'' returning id::text','ERROR: Automatic activity fields require the server');
SELECT public.t('ordinary member cannot call the publisher directly','authenticated','aaaaaaaa-0000-4000-8000-000000000001','select public.publish_community_activity(''aaaaaaaa-0000-4000-8000-000000000001'',''seller'',''aaaaaaaa-0000-4000-8000-000000000001'',''Forged'',null)','ERROR: permission denied for function publish_community_activity');
SET ROLE authenticated;
SELECT set_config('request.jwt.claims','{"role":"authenticated","sub":"aaaaaaaa-0000-4000-8000-000000000001"}',false);
INSERT INTO public.posts(user_id,username,caption) VALUES('aaaaaaaa-0000-4000-8000-000000000001','activityowner','Second ordinary post');
RESET ROLE;
SELECT set_config('request.jwt.claims','',false);
SELECT public.t('ordinary text posting still works','authenticated','aaaaaaaa-0000-4000-8000-000000000001','select count(*) from public.posts where caption=''Second ordinary post'' and user_id=auth.uid()','1');
SELECT public.t('owner deletes only the automatic item post','authenticated','aaaaaaaa-0000-4000-8000-000000000001','select public.soft_delete_post((select id from public.posts where activity_kind=''vault_item''))','');
SELECT public.t('deleting the post does not change the public Vault item','authenticated','aaaaaaaa-0000-4000-8000-000000000001','select visibility from public.vault_cards where id=''30000000-0000-4000-8000-000000000001''','public');
UPDATE public.vault_cards SET visibility='private' WHERE id='30000000-0000-4000-8000-000000000001';
SELECT public.t('deleted automatic post does not block public Vault restoration','postgres',NULL,'update public.vault_cards set visibility=''public'' where id=''30000000-0000-4000-8000-000000000001'' returning visibility','public');
SELECT public.t('privacy retries never recreate a deleted automatic post','anon',NULL,'select count(*) from public.posts where activity_kind=''vault_item''','0');
SELECT public.t('the independent Vault announcement remains','anon',NULL,'select count(*) from public.posts where activity_kind=''vault_announcement''','1');

INSERT INTO public.member_synced_state(user_id,kind,payload) VALUES('aaaaaaaa-0000-4000-8000-000000000001','activity','{"tracking":true,"viewed":[],"communityActivity":{"enabled":false}}');
SELECT public.t('master opt-out immediately hides automatic activity from visitors','anon',NULL,'select count(*) from public.posts where activity_kind is not null','0');
INSERT INTO public.vault_cards(id,user_id,name,visibility,is_demo,is_sold,accept_trades) VALUES('30000000-0000-4000-8000-000000000002','aaaaaaaa-0000-4000-8000-000000000001','Opted Out Item','public',false,false,false);
SELECT public.t('master opt-out prevents new automatic posts','anon',NULL,'select count(*) from public.posts where activity_source_id=''30000000-0000-4000-8000-000000000002''','0');
SELECT public.t('another member cannot read the private sharing choices','authenticated','bbbbbbbb-0000-4000-8000-000000000002','select count(*) from public.member_synced_state where user_id=''aaaaaaaa-0000-4000-8000-000000000001''','0');
UPDATE public.member_synced_state SET payload=jsonb_set(payload,'{communityActivity}','{"enabled":true,"kinds":{"trade":false}}'::jsonb) WHERE user_id='aaaaaaaa-0000-4000-8000-000000000001' AND kind='activity';
SELECT public.t('master opt-in restores the still-existing announcement','anon',NULL,'select count(*) from public.posts where activity_kind=''vault_announcement''','1');
INSERT INTO public.vault_cards(id,user_id,name,visibility,is_demo,is_sold,accept_trades,collection_only) VALUES('30000000-0000-4000-8000-000000000003','aaaaaaaa-0000-4000-8000-000000000001','Trade Opted Out','public',false,false,true,false);
SELECT public.t('per-family trade opt-out prevents that automatic post','anon',NULL,'select count(*) from public.posts where activity_kind=''trade'' and activity_source_id=''30000000-0000-4000-8000-000000000003''','0');
UPDATE public.member_synced_state SET payload=jsonb_set(payload,'{communityActivity,kinds,trade}','true'::jsonb) WHERE user_id='aaaaaaaa-0000-4000-8000-000000000001' AND kind='activity';
INSERT INTO public.vault_cards(id,user_id,name,visibility,is_demo,is_sold,accept_trades,collection_only) VALUES('30000000-0000-4000-8000-000000000004','aaaaaaaa-0000-4000-8000-000000000001','Public Trade Camera','public',false,false,true,false);
SELECT public.t('public trade creates one trade card and no duplicate item card','anon',NULL,'select count(*) from public.posts where activity_source_id=''30000000-0000-4000-8000-000000000004''','1');
SELECT public.t('trade card opens the exact public item','anon',NULL,'select activity_kind||''|''||activity_href from public.posts where activity_source_id=''30000000-0000-4000-8000-000000000004''','trade|/vault/discover?owner=activityowner&item=30000000-0000-4000-8000-000000000004');
UPDATE public.vault_cards SET accept_trades=false WHERE id='30000000-0000-4000-8000-000000000004';
SELECT public.t('closing trade availability hides the trade card','anon',NULL,'select count(*) from public.posts where activity_kind=''trade'' and activity_source_id=''30000000-0000-4000-8000-000000000004''','0');

INSERT INTO public.scheduled_shows(id,seller_id,seller_username,title,scheduled_for,categories,thumbnail_url) VALUES
 ('40000000-0000-4000-8000-000000000001','aaaaaaaa-0000-4000-8000-000000000001','activityowner','Camera Collectors Show',now()+interval '2 days','{}','https://images.test/show.jpg'),
 ('40000000-0000-4000-8000-000000000002','aaaaaaaa-0000-4000-8000-000000000001','activityowner','Past Show',now()-interval '2 days','{}',NULL);
SELECT public.t('future scheduled show becomes a clickable activity','anon',NULL,'select activity_kind||''|''||activity_href from public.posts where activity_source_id=''40000000-0000-4000-8000-000000000001''','show|/shows/40000000-0000-4000-8000-000000000001');
SELECT public.t('past show never becomes activity','anon',NULL,'select count(*) from public.posts where activity_source_id=''40000000-0000-4000-8000-000000000002''','0');
UPDATE public.scheduled_shows SET scheduled_for=now()-interval '1 hour' WHERE id='40000000-0000-4000-8000-000000000001';
SELECT public.t('a show moved into the past loses public activity','anon',NULL,'select count(*) from public.posts where activity_source_id=''40000000-0000-4000-8000-000000000001''','0');
UPDATE public.scheduled_shows SET scheduled_for=now()+interval '3 days' WHERE id='40000000-0000-4000-8000-000000000001';
SELECT public.t('rescheduling reuses the same show post','anon',NULL,'select count(*) from public.posts where activity_source_id=''40000000-0000-4000-8000-000000000001''','1');
DELETE FROM public.scheduled_shows WHERE id='40000000-0000-4000-8000-000000000001';
SELECT public.t('deleting a show hides its activity without deleting the post','anon',NULL,'select count(*) from public.posts where activity_source_id=''40000000-0000-4000-8000-000000000001''','0');

UPDATE public.profiles SET is_seller=true,seller_status='approved',store_logo_url='https://images.test/store.jpg' WHERE id='aaaaaaaa-0000-4000-8000-000000000001';
SELECT public.t('newly approved seller store becomes activity','anon',NULL,'select activity_kind||''|''||activity_href from public.posts where activity_kind=''seller''','seller|/seller/activityowner');
UPDATE public.profiles SET store_logo_url='https://images.test/store2.jpg' WHERE id='aaaaaaaa-0000-4000-8000-000000000001';
SELECT public.t('seller profile edits do not duplicate the store announcement','anon',NULL,'select count(*) from public.posts where activity_kind=''seller''','1');
UPDATE public.profiles SET seller_status='suspended' WHERE id='aaaaaaaa-0000-4000-8000-000000000001';
SELECT public.t('seller no longer approved loses public store activity','anon',NULL,'select count(*) from public.posts where activity_kind=''seller''','0');
UPDATE public.profiles SET seller_status='approved' WHERE id='aaaaaaaa-0000-4000-8000-000000000001';
SELECT public.t('reapproval reuses the store activity row','anon',NULL,'select count(*) from public.posts where activity_kind=''seller''','1');

INSERT INTO public.user_achievements(id,user_id,achievement_id) VALUES
 ('60000000-0000-4000-8000-000000000001','aaaaaaaa-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001'),
 ('60000000-0000-4000-8000-000000000002','aaaaaaaa-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002'),
 ('60000000-0000-4000-8000-000000000003','aaaaaaaa-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000003');
SELECT public.t('eligible achievement becomes activity with the Rewards destination','anon',NULL,'select activity_kind||''|''||activity_href from public.posts where activity_source_id=''60000000-0000-4000-8000-000000000001''','achievement|/rewards');
SELECT public.t('secret achievement never becomes activity','anon',NULL,'select count(*) from public.posts where activity_source_id=''60000000-0000-4000-8000-000000000002''','0');
SELECT public.t('retired Arena achievement never becomes activity','anon',NULL,'select count(*) from public.posts where activity_source_id=''60000000-0000-4000-8000-000000000003''','0');
UPDATE public.achievements SET is_secret=true WHERE id='20000000-0000-4000-8000-000000000001';
SELECT public.t('achievement later marked secret loses public activity','anon',NULL,'select count(*) from public.posts where activity_source_id=''60000000-0000-4000-8000-000000000001''','0');
SELECT public.t('owner deletes achievement automatic post','authenticated','aaaaaaaa-0000-4000-8000-000000000001','select public.soft_delete_post((select id from public.posts where activity_source_id=''60000000-0000-4000-8000-000000000001''))','');
UPDATE public.achievements SET is_secret=false WHERE id='20000000-0000-4000-8000-000000000001';
SELECT public.t('deleted achievement post does not block definition privacy changes','postgres',NULL,'select count(*) from public.posts where activity_source_id=''60000000-0000-4000-8000-000000000001'' and deleted_at is not null','1');

INSERT INTO public.listings(id,seller_id,title,image_url,visibility,is_demo,closed_at,expires_at,quantity,auction_status,channel,category,department) VALUES
 ('50000000-0000-4000-8000-000000000001','aaaaaaaa-0000-4000-8000-000000000001','Vintage Camera Body','https://images.test/listing.jpg','public',false,NULL,now()+interval '5 days',1,'active','marketplace','photography','electronics'),
 ('50000000-0000-4000-8000-000000000002','aaaaaaaa-0000-4000-8000-000000000001','Draft Collectible',NULL,'public',false,NULL,now()+interval '5 days',1,'draft','marketplace','toys','toys');
SELECT public.t('public multi-category merchandise becomes activity','anon',NULL,'select caption||''|''||activity_href from public.posts where activity_source_id=''50000000-0000-4000-8000-000000000001''','New public merchandise: Vintage Camera Body|/market/50000000-0000-4000-8000-000000000001');
SELECT public.t('draft merchandise never becomes activity','anon',NULL,'select count(*) from public.posts where activity_source_id=''50000000-0000-4000-8000-000000000002''','0');
UPDATE public.listings SET visibility='private' WHERE id='50000000-0000-4000-8000-000000000001';
SELECT public.t('private merchandise loses activity','anon',NULL,'select count(*) from public.posts where activity_source_id=''50000000-0000-4000-8000-000000000001''','0');
UPDATE public.listings SET visibility='public' WHERE id='50000000-0000-4000-8000-000000000001';
SELECT public.t('merchandise privacy flip does not duplicate the post','anon',NULL,'select count(*) from public.posts where activity_source_id=''50000000-0000-4000-8000-000000000001''','1');
UPDATE public.listings SET closed_at=now() WHERE id='50000000-0000-4000-8000-000000000001';
SELECT public.t('closed merchandise loses activity','anon',NULL,'select count(*) from public.posts where activity_source_id=''50000000-0000-4000-8000-000000000001''','0');

INSERT INTO public.listings(id,seller_id,title,visibility,is_demo,closed_at,expires_at,quantity,auction_status,channel,category,department)
SELECT ('50000000-0000-4000-8000-'||lpad((100+d.n)::text,12,'0'))::uuid,'aaaaaaaa-0000-4000-8000-000000000001','Eligible '||d.department,'public',false,NULL,now()+interval '5 days',1,'active',CASE WHEN d.n%2=0 THEN 'pb_store' ELSE 'marketplace' END,'category-'||d.n,d.department
FROM unnest(ARRAY['Automotive','Electronics','Trading Cards & Collectibles','Fashion','Tools & Equipment','Home & Furniture','Sports & Outdoors','Gaming','Business & Industrial','Music & Entertainment','Garden & Outdoors']) WITH ORDINALITY AS d(department,n);
SELECT public.t('every approved merchandise department becomes activity across Marketplace and PB Hub','anon',NULL,'select count(*) from public.posts p join public.listings l on l.id=p.activity_source_id where p.activity_kind=''merchandise'' and l.title like ''Eligible %''','11');

UPDATE public.member_synced_state SET payload=jsonb_set(payload,'{communityActivity}','{"enabled":"invalid","kinds":{"vault":7}}'::jsonb) WHERE user_id='aaaaaaaa-0000-4000-8000-000000000001' AND kind='activity';
SELECT public.t('malformed member choices fail open to the approved default without breaking source writes','anon',NULL,'select count(*) from public.posts where activity_kind=''vault_announcement''','1');
UPDATE public.member_synced_state SET payload=jsonb_set(payload,'{communityActivity}','{"enabled":true,"kinds":{"vault":true,"show":true,"seller":true,"achievement":true,"trade":true,"merchandise":true}}'::jsonb) WHERE user_id='aaaaaaaa-0000-4000-8000-000000000001' AND kind='activity';
SELECT public.t('all ordinary posts remain visible beside activity','anon',NULL,'select count(*) from public.posts where activity_kind is null','2');
