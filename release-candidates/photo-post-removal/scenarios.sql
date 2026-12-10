\set A '00000000-0000-0000-0000-0000000000a1'
\set B '00000000-0000-0000-0000-0000000000b1'
\set P1 '00000000-0000-0000-0000-00000000a001'
\set P2 '00000000-0000-0000-0000-00000000a002'
\set PB '00000000-0000-0000-0000-00000000b001'
-- Who may run the delete step and read the copies.
select t('a signed-in member cannot run the delete step directly', 'authenticated', :'A', format($$select remove_personal_post(%L, %L)::text$$, :'P1', :'A'), 'ERROR 42501');
select t('a visitor cannot run the delete step', 'anon', null, format($$select remove_personal_post(%L, %L)::text$$, :'P1', :'A'), 'ERROR 42501');
select t('the server cannot delete a post for someone who is not its author', 'service_role', null, format($$select remove_personal_post(%L, %L)::text$$, :'P1', :'B'), 'false');
select t('that refused attempt left the post in place', 'service_role', null, format($$select count(*)::text from personal_social_posts where id = %L$$, :'P1'), '1');
select t('a post that does not exist answers no, without an error', 'service_role', null, format($$select remove_personal_post(gen_random_uuid(), %L)::text$$, :'A'), 'false');
-- Deleting a post with two photos, a comment and two likes.
select t('the author''s photo post is deleted', 'service_role', null, format($$select remove_personal_post(%L, %L, '{"a1/p/one.jpg":"retained/a1/x/one.jpg","a1/p/two.jpg":"retained/a1/x/two.jpg"}')::text$$, :'P1', :'A'), 'true');
select t('the author no longer sees it', 'authenticated', :'A', format($$select count(*)::text from personal_social_posts where id = %L$$, :'P1'), '0');
select t('its photo records are gone for the author', 'authenticated', :'A', format($$select count(*)::text from personal_social_media where post_id = %L$$, :'P1'), '0');
select t('its comments and likes are gone from the live tables', 'service_role', null, format($$select (select count(*) from personal_social_comments where post_id = %L) || '/' || (select count(*) from personal_social_reactions where post_id = %L)$$, :'P1', :'P1'), '0/0');
select t('the staff copy keeps the words, audience, pin and original time', 'service_role', null, format($$select caption || '|' || audience || '|' || pinned || '|' || (created_at at time zone 'utc')::text from personal_social_removed_posts where id = %L$$, :'P1'), 'Logo|public|true|2026-12-09 10:00:00');
select t('the staff copy lists both photos at their staff-only place, in order', 'service_role', null, format($$select string_agg(m ->> 'object_path', ',' order by ord) from personal_social_removed_posts, jsonb_array_elements(media) with ordinality x(m, ord) where id = %L$$, :'P1'), 'retained/a1/x/one.jpg,retained/a1/x/two.jpg');
select t('the staff copy remembers where each photo was', 'service_role', null, format($$select media -> 0 ->> 'original_path' from personal_social_removed_posts where id = %L$$, :'P1'), 'a1/p/one.jpg');
select t('the staff copy keeps the comment and who wrote it', 'service_role', null, format($$select (comments -> 0 ->> 'content') || '|' || (comments -> 0 ->> 'user_id') from personal_social_removed_posts where id = %L$$, :'P1'), 'Nice logo|' || :'B');
select t('the staff copy keeps the like count and who deleted it', 'service_role', null, format($$select reaction_count || '|' || removed_by from personal_social_removed_posts where id = %L$$, :'P1'), '2|' || :'A');
select t('deleting the same post again answers no', 'service_role', null, format($$select remove_personal_post(%L, %L)::text$$, :'P1', :'A'), 'false');
select t('and adds no second copy', 'service_role', null, format($$select count(*)::text from personal_social_removed_posts where id = %L$$, :'P1'), '1');
-- Nothing else is touched.
select t('the author''s other photo post and its photo stay', 'authenticated', :'A', $$select (select count(*) from personal_social_posts) || '/' || (select count(*) from personal_social_media where post_id is not null)$$, '2/1');
select t('the profile picture record stays', 'authenticated', :'A', $$select count(*)::text from personal_social_media where slot = 'avatar'$$, '1');
select t('another member''s post and the comment on the other post stay', 'service_role', null, format($$select (select count(*) from personal_social_posts where id = %L) || '/' || (select count(*) from personal_social_comments)$$, :'PB'), '1/1');
-- A post with words only.
select t('a words-only post is deleted', 'service_role', null, format($$select remove_personal_post(%L, %L)::text$$, :'P2', :'A'), 'true');
select t('its staff copy has an empty photo list', 'service_role', null, format($$select media::text from personal_social_removed_posts where id = %L$$, :'P2'), '[]');
-- Nobody but the server reads or changes the copies.
select t('the author cannot read the staff copies', 'authenticated', :'A', $$select count(*)::text from personal_social_removed_posts$$, 'ERROR 42501');
select t('another member cannot read the staff copies', 'authenticated', :'B', $$select count(*)::text from personal_social_removed_posts$$, 'ERROR 42501');
select t('a visitor cannot read the staff copies', 'anon', null, $$select count(*)::text from personal_social_removed_posts$$, 'ERROR 42501');
select t('the server reads both copies', 'service_role', null, $$select count(*)::text from personal_social_removed_posts$$, '2');
select t('even the server cannot edit a copy', 'service_role', null, $$with x as (update personal_social_removed_posts set caption = 'changed' returning 1) select count(*)::text from x$$, 'ERROR 42501');
select t('even the server cannot erase a copy', 'service_role', null, $$with x as (delete from personal_social_removed_posts returning 1) select count(*)::text from x$$, 'ERROR 42501');
select t('even the server cannot write a copy except through the delete step', 'service_role', null, format($$with x as (insert into personal_social_removed_posts (id, user_id, caption, audience, allow_comments, pinned, created_at, removed_by) values (gen_random_uuid(), %L, 'fake', 'public', true, false, now(), %L) returning 1) select count(*)::text from x$$, :'A', :'A'), 'ERROR 42501');
