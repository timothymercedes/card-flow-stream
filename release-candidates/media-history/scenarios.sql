\set A '00000000-0000-0000-0000-0000000000a1'
\set B '00000000-0000-0000-0000-0000000000a2'
select t('first recovery records the 8 pictures that belong to existing members', null, $$select recorded::text from recover_member_media()$$, '8');
select t('running it again records nothing new (no duplicates)', null, $$select recorded || ':' || already from recover_member_media()$$, '0:8');
select t('a deleted account''s file, an ordinary listing photo and an unlinked post photo are skipped (deleted posts are not even read)', null, $$select skipped::text from recover_member_media()$$, '3');
select t('a deleted post is never recorded', null, $$select count(*)::text from member_media_history where object_path like 'retained/%'$$, '0');
select t('a file of an account that no longer exists is never recorded', null, $$select count(*)::text from member_media_history where object_path like '%avatar-gone%'$$, '0');
select t('original upload times are kept exactly', null, $$select to_char(uploaded_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') from member_media_history where object_path like '%/avatar-1.jpg' and user_id = '00000000-0000-0000-0000-0000000000a1'$$, '2026-12-01 10:00');
select t('the current profile picture is marked current, the earlier one is not', null, $$select string_agg(is_current::text, ',' order by uploaded_at) from member_media_history where bucket = 'avatars' and user_id = '00000000-0000-0000-0000-0000000000a1'$$, 'false,true');
select t('the current store logo is marked current, the earlier one and an unused banner are not', null, $$select string_agg(kind || '=' || is_current, ',' order by object_path) from member_media_history where bucket = 'listing-images'$$, 'store_banner=false,store_logo=false,store_logo=true');
select t('profile picture and store logo stay separate kinds', null, $$select count(distinct kind)::text from member_media_history where user_id = '00000000-0000-0000-0000-0000000000a1'$$, '4');
select t('every recovered picture starts private', null, $$select count(*)::text from member_media_history where visibility <> 'private'$$, '0');
select t('a member reads their own history', :'A', $$select count(*)::text from member_media_history$$, '7');
select t('another member reads only their own', :'B', $$select count(*)::text from member_media_history$$, '1');
select t('a signed-out visitor reads nothing', 'anon', $$select count(*)::text from member_media_history$$, 'ERROR:%permission denied%');
select t('a browser cannot add a record', :'A', $$insert into member_media_history (user_id, kind, bucket, object_path) values ('00000000-0000-0000-0000-0000000000a1', 'photo', 'x', 'y') returning 1$$, 'ERROR:%permission denied%');
select t('a browser cannot change a record directly', :'A', $$update member_media_history set visibility = 'public' returning 1$$, 'ERROR:%permission denied%');
select t('a browser cannot run the recovery', :'A', $$select recorded::text from recover_member_media()$$, 'ERROR:%permission denied%');
select t('a member cannot publish another member''s picture', :'B', $$select set_member_media_visibility((select id from member_media_history where user_id = '00000000-0000-0000-0000-0000000000a1' limit 1), 'public')::text$$, 'false');
select t('the owner can choose to show one of their pictures', :'A', $$select set_member_media_visibility((select id from member_media_history where object_path like '%/avatar-1.jpg' and user_id = auth.uid()), 'public')::text$$, 'true');
select t('only that one picture became visible', null, $$select count(*)::text from member_media_history where visibility = 'public'$$, '1');
select t('an unknown visibility is refused', :'A', $$select set_member_media_visibility((select id from member_media_history limit 1), 'everyone')::text$$, 'false');
select t('the owner''s choice survives another recovery run', null, $$select (select recorded from recover_member_media())::text || ':' || (select count(*) from member_media_history where visibility = 'public')$$, '0:1');
select t('no file was removed or added', null, $$select count(*)::text from storage.objects$$, '12');
