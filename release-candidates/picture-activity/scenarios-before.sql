-- Before the change: the fault the Owner reported, reproduced.
insert into public.member_media_history (id, user_id, kind, bucket, object_path, uploaded_at, is_current, visibility, source) values
 ('00000000-0000-0000-0000-00000000b001', '00000000-0000-0000-0000-0000000000a1', 'profile_picture', 'avatars', '00000000-0000-0000-0000-0000000000a1/avatar-1.jpg', now(), true, 'public', 'upload');
select chk('before: a new public profile picture creates no Community post (the reported fault)', $$select count(*)::text from posts where user_id='00000000-0000-0000-0000-0000000000a1'$$, '0');
insert into public.store_appearance (seller_id, published, published_at) values ('00000000-0000-0000-0000-0000000000a1', '{"v":1}', now());
update public.store_appearance set published = '{"v":2}', last_announced_at = null where seller_id = '00000000-0000-0000-0000-0000000000a1';
select chk('before: a redesign without the opt-in tick is not announced (the reported fault)', $$select count(*)::text from posts where activity_kind='store_design'$$, '1');
select public.publish_community_activity('00000000-0000-0000-0000-0000000000a1','seller','00000000-0000-0000-0000-0000000000a1','{{username}} opened a store.',null);
select t('before: an existing kind of automatic post is visible to another member', '00000000-0000-0000-0000-0000000000a3', $$select public.social_post_visible(id)::text from posts where activity_kind='seller'$$, 'true');
delete from public.posts where activity_kind = 'store_design'; delete from public.store_events; delete from public.store_appearance; delete from public.member_media_history;
