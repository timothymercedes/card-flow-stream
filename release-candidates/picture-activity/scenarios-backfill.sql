\set O '00000000-0000-0000-0000-0000000000a4'
-- Earlier pictures of a member the trigger never saw (recovered rows), and a store published before announcements existed.
create temp table a0 as select count(*) c from public.posts where user_id='00000000-0000-0000-0000-0000000000a1';
delete from public.member_media_history where object_path like '%/old-recovered.jpg';
\i backfill.sql
select chk('recovery adds nothing for a member whose pictures were announced as they were saved', $$select ((select count(*) from posts where user_id='00000000-0000-0000-0000-0000000000a1') - (select c from a0))::text$$, '0');
insert into public.member_media_history (id, user_id, kind, bucket, object_path, uploaded_at, is_current, visibility, source) values
 ('00000000-0000-0000-0000-00000000c001', :'O', 'store_logo', 'listing-images', :'O' || '/store-logo-1.jpg', '2026-12-11 20:57:14+00', false, 'public', 'recovered'),
 ('00000000-0000-0000-0000-00000000c002', :'O', 'store_logo', 'listing-images', :'O' || '/store-logo-2.jpg', '2026-12-11 21:02:29+00', false, 'public', 'recovered'),
 ('00000000-0000-0000-0000-00000000c003', :'O', 'store_logo', 'listing-images', :'O' || '/store-logo-3.jpg', '2026-12-11 21:05:13+00', false, 'public', 'recovered'),
 ('00000000-0000-0000-0000-00000000c004', :'O', 'profile_picture', 'avatars', :'O' || '/avatar-9.jpg', '2026-12-06 22:05:20+00', true, 'public', 'recovered'),
 ('00000000-0000-0000-0000-00000000c005', :'O', 'profile_picture', 'avatars', :'O' || '/avatar-hidden.jpg', '2026-12-01 10:00:00+00', false, 'private', 'recovered'),
 ('00000000-0000-0000-0000-00000000c006', :'O', 'profile_picture', 'avatars', :'O' || '/avatar-nodate.jpg', null, false, 'public', 'recovered'),
 ('00000000-0000-0000-0000-00000000c007', :'O', 'profile_picture', 'personal-profile-media', :'O' || '/private-store.jpg', '2026-12-02 10:00:00+00', false, 'public', 'recovered');
alter table public.store_appearance disable trigger store_design_announce;
insert into public.store_appearance (seller_id, published, published_at) values (:'O', '{"v":1}', '2026-12-12 18:29:13+00');
alter table public.store_appearance enable trigger store_design_announce;
create temp table n0 as select count(*) c from public.notifications;
\i backfill.sql
select chk('recovery: one post per picture, bursts folded, private, undated and private-storage pictures left out', $$select string_agg(activity_kind||'@'||to_char(created_at at time zone 'utc','MM-DD HH24:MI'), ', ' order by created_at) from posts where user_id='00000000-0000-0000-0000-0000000000a4'$$, 'profile_picture@12-06 22:05, store_logo@12-11 21:05, store_design@12-12 18:29');
select chk('recovered posts keep the picture, owner and original date', $$select username||' | '||image_url||' | '||(created_at = '2026-12-11 21:05:13+00')::text from posts where activity_source_id='00000000-0000-0000-0000-00000000c003'$$, 'older | https://x.test/storage/v1/object/public/listing-images/00000000-0000-0000-0000-0000000000a4/store-logo-3.jpg | true');
select t('a recovered post is visible to another member', '00000000-0000-0000-0000-0000000000a3', $$select public.social_post_visible(id)::text from posts where activity_source_id='00000000-0000-0000-0000-00000000c004'$$, 'true');
select chk('recovery notifies nobody', $$select ((select count(*) from notifications) - (select c from n0))::text$$, '0');
create temp table p0 as select count(*) c, md5(string_agg(id::text||created_at::text||coalesce(image_url,''), ',' order by id)) h from public.posts;
\i backfill.sql
select chk('running the recovery again changes nothing', $$select ((select count(*) from posts) = (select c from p0) and (select md5(string_agg(id::text||created_at::text||coalesce(image_url,''), ',' order by id)) from posts) = (select h from p0))::text$$, 'true');
create table public.keep0 as select (select count(*) from posts) p, (select count(*) from post_comments) c, (select count(*) from member_media_history) m, (select count(*) from store_events) e;
