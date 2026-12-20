\set A '00000000-0000-0000-0000-0000000000a1'
\set V '00000000-0000-0000-0000-0000000000a3'
select t('an existing kind of automatic post is still visible after the change', :'V', $$select public.social_post_visible(id)::text from posts where activity_kind='seller'$$, 'true');
select chk('an ordinary post is unaffected by the visibility step', $$select public.community_activity_current(p)::text from (select (null::posts).*) p$$, 'true');

-- Profile picture
insert into public.member_media_history (id, user_id, kind, bucket, object_path, uploaded_at, is_current, visibility, source) values
 ('00000000-0000-0000-0000-00000000b001', :'A', 'profile_picture', 'avatars', :'A' || '/avatar-1.jpg', now(), true, 'public', 'upload');
select chk('a new public profile picture creates exactly one post', $$select count(*)::text from posts where activity_kind='profile_picture'$$, '1');
select chk('the post carries the picture, the sentence and the profile link', $$select caption||' | '||image_url||' | '||activity_href||' | '||visibility||' | '||moderation_status from posts where activity_kind='profile_picture'$$, '@meek updated their profile picture. | https://x.test/storage/v1/object/public/avatars/00000000-0000-0000-0000-0000000000a1/avatar-1.jpg | /@meek | public | approved');
select t('another member sees the picture post', :'V', $$select public.social_post_visible(id)::text from posts where activity_kind='profile_picture'$$, 'true');
select t('a signed-out visitor sees the picture post', 'anon', $$select public.social_post_visible(id)::text from posts where activity_kind='profile_picture'$$, 'true');
select t('the owner hides the picture in Photos', :'A', $$select public.set_member_media_visibility('00000000-0000-0000-0000-00000000b001','private')::text$$, 'true');
select t('hiding the picture hides its post at once', :'V', $$select public.social_post_visible(id)::text from posts where activity_kind='profile_picture'$$, 'false');
select t('the owner still sees their own post', :'A', $$select public.social_post_visible(id)::text from posts where activity_kind='profile_picture'$$, 'true');
select t('the owner shows the picture again', :'A', $$select public.set_member_media_visibility('00000000-0000-0000-0000-00000000b001','public')::text$$, 'true');
select t('showing it again brings the same post back', :'V', $$select public.social_post_visible(id)::text from posts where activity_kind='profile_picture'$$, 'true');
select public.publish_community_activity(:'A','profile_picture','00000000-0000-0000-0000-00000000b001','{{username}} updated their profile picture.',null);
select chk('announcing the same picture twice creates no duplicate', $$select count(*)::text from posts where activity_kind='profile_picture'$$, '1');

-- Several changes in a row keep one post that follows the newest picture and keeps its engagement
insert into public.post_comments (post_id, user_id, username, content) select id, :'V', 'viewer', 'Nice picture' from posts where activity_kind='profile_picture';
update public.profiles set avatar_url = 'https://x.test/storage/v1/object/public/avatars/' || :'A' || '/avatar-2.jpg?v=3' where id = :'A';
update public.member_media_history set is_current = false where id = '00000000-0000-0000-0000-00000000b001';
insert into public.member_media_history (id, user_id, kind, bucket, object_path, uploaded_at, is_current, visibility, source) values
 ('00000000-0000-0000-0000-00000000b002', :'A', 'profile_picture', 'avatars', :'A' || '/avatar-2.jpg', now(), true, 'public', 'upload');
select chk('a second change within thirty minutes keeps one post', $$select count(*)::text from posts where activity_kind='profile_picture'$$, '1');
select chk('that post now shows the newest picture', $$select activity_source_id::text||' | '||image_url from posts where activity_kind='profile_picture'$$, '00000000-0000-0000-0000-00000000b002 | https://x.test/storage/v1/object/public/avatars/00000000-0000-0000-0000-0000000000a1/avatar-2.jpg');
select chk('and keeps its comment', $$select count(*)::text from post_comments c join posts p on p.id=c.post_id where p.activity_kind='profile_picture'$$, '1');
update public.posts set created_at = now() - interval '31 minutes' where activity_kind='profile_picture';
update public.profiles set avatar_url = 'https://x.test/storage/v1/object/public/avatars/' || :'A' || '/avatar-3.jpg' where id = :'A';
update public.member_media_history set is_current = false where id = '00000000-0000-0000-0000-00000000b002';
insert into public.member_media_history (id, user_id, kind, bucket, object_path, uploaded_at, is_current, visibility, source) values
 ('00000000-0000-0000-0000-00000000b003', :'A', 'profile_picture', 'avatars', :'A' || '/avatar-3.jpg', now(), true, 'public', 'upload');
select chk('a change more than thirty minutes later is a new post', $$select count(*)::text from posts where activity_kind='profile_picture'$$, '2');
select t('the earlier picture stays public in Photos and its post stays visible', :'V', $$select public.social_post_visible(id)::text from posts where activity_source_id='00000000-0000-0000-0000-00000000b002'$$, 'true');
delete from public.member_media_history where id = '00000000-0000-0000-0000-00000000b002';
select t('deleting a picture from Photos hides its post', :'V', $$select public.social_post_visible(id)::text from posts where activity_source_id='00000000-0000-0000-0000-00000000b002'$$, 'false');
select chk('and the post with its comment is kept, not erased', $$select count(*)::text from post_comments$$, '1');

-- What is never announced
insert into public.member_media_history (user_id, kind, bucket, object_path, uploaded_at, is_current, visibility, source) values
 (:'A', 'profile_picture', 'avatars', :'A' || '/old-recovered.jpg', now() - interval '9 days', false, 'public', 'recovered'),
 (:'A', 'profile_picture', 'avatars', :'A' || '/private-one.jpg', now(), true, 'private', 'upload'),
 (:'A', 'profile_picture', 'avatars', :'A' || '/not-in-use.jpg', now(), true, 'public', 'upload'),
 (:'A', 'photo', 'avatars', :'A' || '/some-photo.jpg', now(), true, 'public', 'upload'),
 (:'A', 'profile_picture', 'avatars', '00000000-0000-0000-0000-0000000000a3/avatar-3.jpg', now(), true, 'public', 'upload');
select chk('recovered, private, unused, other kinds and files outside the member''s folder are not announced', $$select count(*)::text from posts where activity_kind='profile_picture'$$, '2');
insert into public.member_media_history (user_id, kind, bucket, object_path, uploaded_at, is_current, visibility, source) values
 ('00000000-0000-0000-0000-0000000000a5', 'profile_picture', 'avatars', '00000000-0000-0000-0000-0000000000a5/x.jpg', now(), true, 'public', 'upload');
select chk('a picture whose announcement cannot be made is still saved', $$select count(*)::text from member_media_history where user_id='00000000-0000-0000-0000-0000000000a5'$$, '1');

-- Store logo and banner
insert into public.member_media_history (id, user_id, kind, bucket, object_path, uploaded_at, is_current, visibility, source) values
 ('00000000-0000-0000-0000-00000000b010', :'A', 'store_logo', 'listing-images', :'A' || '/store-logo-a.jpg', now(), true, 'public', 'upload'),
 ('00000000-0000-0000-0000-00000000b011', '00000000-0000-0000-0000-0000000000a2', 'store_logo', 'listing-images', '00000000-0000-0000-0000-0000000000a2/store-logo-a.jpg', now(), true, 'public', 'upload');
select chk('a new store logo creates a post that opens the store', $$select caption||' | '||activity_href from posts where activity_source_id='00000000-0000-0000-0000-00000000b010'$$, '@meek updated their store logo. | /seller/meek');
select t('an approved store''s logo post is visible', :'V', $$select public.social_post_visible(id)::text from posts where activity_source_id='00000000-0000-0000-0000-00000000b010'$$, 'true');
select t('a store that is not approved yet has no visible logo post', :'V', $$select coalesce(bool_or(public.social_post_visible(id)),false)::text from posts where activity_source_id='00000000-0000-0000-0000-00000000b011'$$, 'false');
update public.profiles set seller_status = 'suspended' where id = :'A';
select t('a store losing approval hides its logo post', :'V', $$select public.social_post_visible(id)::text from posts where activity_source_id='00000000-0000-0000-0000-00000000b010'$$, 'false');
update public.profiles set seller_status = 'approved' where id = :'A';

-- Cover photo: a sentence without the picture, only while the profile is public
insert into public.member_media_history (id, user_id, kind, bucket, object_path, uploaded_at, is_current, visibility, source) values
 ('00000000-0000-0000-0000-00000000b020', :'A', 'cover_photo', 'personal-profile-media', :'A' || '/cover-1.jpg', now(), true, 'public', 'upload');
select chk('a new cover photo creates a post without exposing the private file', $$select caption||' | '||coalesce(image_url,'no picture')||' | '||activity_href from posts where activity_kind='cover_photo'$$, '@meek updated their cover photo. | no picture | /@meek');
select t('a cover post stays hidden while the profile is not public', :'V', $$select public.social_post_visible(id)::text from posts where activity_kind='cover_photo'$$, 'false');
update public.personal_social_identities set audience = 'public' where user_id = :'A';
select t('and is visible once the profile is public', :'V', $$select public.social_post_visible(id)::text from posts where activity_kind='cover_photo'$$, 'true');

-- The member's own choice
insert into public.member_synced_state (user_id, kind, payload) values (:'A', 'activity', '{"communityActivity":{"enabled":true,"kinds":{"pictures":false}}}');
select t('switching picture updates off hides every picture post', :'V', $$select count(*) filter (where public.social_post_visible(id))::text from posts where activity_kind in ('profile_picture','store_logo','cover_photo') and user_id='00000000-0000-0000-0000-0000000000a1'$$, '0');
select t('other automatic posts of that member stay visible', :'V', $$select public.social_post_visible(id)::text from posts where activity_kind='seller'$$, 'true');
update public.posts set created_at = now() - interval '2 hours' where activity_kind = 'store_logo' and user_id = :'A';
update public.profiles set store_logo_url = 'https://x.test/storage/v1/object/public/listing-images/' || :'A' || '/store-logo-b.jpg' where id = :'A';
insert into public.member_media_history (user_id, kind, bucket, object_path, uploaded_at, is_current, visibility, source) values (:'A', 'store_logo', 'listing-images', :'A' || '/store-logo-b.jpg', now(), true, 'public', 'upload');
select chk('while switched off, a new picture creates no post', $$select count(*)::text from posts where activity_kind='store_logo' and user_id='00000000-0000-0000-0000-0000000000a1'$$, '1');
delete from public.member_synced_state where user_id = :'A';
select t('switching back on brings the earlier posts back', :'V', $$select count(*) filter (where public.social_post_visible(id))::text from posts where activity_kind in ('profile_picture','store_logo','cover_photo') and user_id='00000000-0000-0000-0000-0000000000a1'$$, '3');

-- Browsers cannot create or redirect these posts
select t('a member cannot write an automatic picture post themselves', :'A', $$insert into posts(user_id, username, caption, activity_kind, activity_source_id) values ('00000000-0000-0000-0000-0000000000a1','meek','fake','profile_picture','00000000-0000-0000-0000-00000000b003') returning id::text$$, 'ERROR:%');
select t('a member cannot call the announcement step', :'A', $$select public.publish_community_activity('00000000-0000-0000-0000-0000000000a1','profile_picture','00000000-0000-0000-0000-00000000b003','x',null)::text$$, 'ERROR:%permission denied%');
select t('a member cannot point their picture post at another picture', :'A', $$update posts set image_url='https://evil.test/x.jpg' where activity_kind='profile_picture' and user_id='00000000-0000-0000-0000-0000000000a1' returning id::text$$, 'ERROR:%Automatic activity fields require the server%');
select t('a member cannot add picture history rows', :'A', $$insert into member_media_history(user_id, kind, bucket, object_path, is_current, visibility, source) values ('00000000-0000-0000-0000-0000000000a1','profile_picture','avatars','00000000-0000-0000-0000-0000000000a1/z.jpg',true,'public','upload') returning id::text$$, 'ERROR:%permission denied%');

-- Store design: every redesign, at most one a day
insert into public.follows (follower_id, followee_id, notify_store_update) values (:'V', :'A', true);
insert into public.store_appearance (seller_id, published, published_at) values (:'A', '{"v":1}', now());
select chk('a first store design is announced', $$select count(*)::text||' | '||max(caption) from posts where activity_kind='store_design'$$, '1 | Meek Finds (@meek) just published its store design. Visit the store and rate the layout.');
update public.store_appearance set published = '{"v":2}' where seller_id = :'A';
select chk('a second redesign the same day is not announced again', $$select count(*)::text from posts where activity_kind='store_design'$$, '1');
update public.store_appearance set last_announced_at = now() - interval '25 hours' where seller_id = :'A';
update public.store_appearance set published = '{"v":3}' where seller_id = :'A';
select chk('a redesign a day later is announced without the seller asking', $$select count(*)::text from posts where activity_kind='store_design'$$, '2');
update public.store_appearance set draft = '{"d":1}' where seller_id = :'A';
select chk('saving a draft announces nothing', $$select count(*)::text from posts where activity_kind='store_design'$$, '2');
select chk('followers who asked are told once per announcement', $$select count(*)::text from notifications where user_id='00000000-0000-0000-0000-0000000000a3' and type='announcement'$$, '2');
