\set A '''00000000-0000-0000-0000-0000000000a1'''
\set B '''00000000-0000-0000-0000-0000000000b1'''
\set C '''00000000-0000-0000-0000-0000000000c1'''
\set D '''00000000-0000-0000-0000-0000000000d1'''
-- Existing content keeps today's behaviour.
select t('every existing story keeps its private archive (default on)', :A, $$select count(*) filter (where keep_in_archive) || '/' || count(*) from stories$$, '5/5');
select t('an expired story that is not saved is hidden from a stranger', :D, $$select count(*) from stories where id = '00000000-0000-0000-0000-00000000a004'$$, '0');
select t('the owner still reads every one of their own non-deleted stories', :A, $$select count(*) from stories where user_id = auth.uid()$$, '5');
-- Save to profile = put the story in a collection.
select t('owner creates a collection', :A, $$with x as (insert into story_highlights(id, user_id, title) values ('00000000-0000-0000-0000-0000000000f1', auth.uid(), 'Saved Stories') returning 1) select count(*) from x$$, '1');
select t('owner saves a public, a followers and a close-friends story to it', :A, $$with x as (insert into story_highlight_items(highlight_id, story_id) values ('00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-00000000a001'),('00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-00000000a002'),('00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-00000000a003') returning 1) select count(*) from x$$, '3');
select t('a member cannot put someone else''s story in their collection', :A, $$insert into story_highlight_items(highlight_id, story_id) values ('00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-00000000d001') returning 1$$, 'ERROR:%');
select t('a member cannot add to someone else''s collection', :D, $$insert into story_highlight_items(highlight_id, story_id) values ('00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-00000000d001') returning 1$$, 'ERROR:%');
select t('a deleted story cannot be saved', :A, $$insert into story_highlight_items(highlight_id, story_id) values ('00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-00000000a005') returning 1$$, 'ERROR:%');
-- The audience chosen at posting time is kept.
select t('visitor (signed out) sees only the public saved story', null, $$select count(*) from stories where user_id = '00000000-0000-0000-0000-0000000000a1' and expires_at < now()$$, '1');
select t('stranger sees only the public saved story', :D, $$select count(*) from stories where user_id = '00000000-0000-0000-0000-0000000000a1' and expires_at < now()$$, '1');
select t('follower sees the public and followers saved stories', :B, $$select count(*) from stories where user_id = '00000000-0000-0000-0000-0000000000a1' and expires_at < now()$$, '2');
select t('close friend sees the public and close-friends saved stories', :C, $$select count(*) from stories where user_id = '00000000-0000-0000-0000-0000000000a1' and expires_at < now()$$, '2');
select t('stranger sees the collection and only the item open to them', :D, $$select (select count(*) from story_highlights) || '/' || (select count(*) from story_highlight_items)$$, '1/1');
-- Hidden collection.
select t('owner hides the collection', :A, $$with x as (update story_highlights set hidden = true where id = '00000000-0000-0000-0000-0000000000f1' returning 1) select count(*) from x$$, '1');
select t('hidden: stranger sees no collection, no items and no expired story', :D, $$select (select count(*) from story_highlights) || '/' || (select count(*) from story_highlight_items) || '/' || (select count(*) from stories where user_id = '00000000-0000-0000-0000-0000000000a1' and expires_at < now())$$, '0/0/0');
select t('hidden: follower and close friend see nothing saved either', :B, $$select (select count(*) from story_highlights) || '/' || (select count(*) from stories where user_id = '00000000-0000-0000-0000-0000000000a1' and expires_at < now())$$, '0/0');
select t('hidden: a story still inside its 24 hours stays visible as usual', :D, $$select count(*) from stories where id = '00000000-0000-0000-0000-00000000a006'$$, '1');
select t('hidden: the owner still sees the collection and its three stories', :A, $$select (select count(*) from story_highlights) || '/' || (select count(*) from story_highlight_items)$$, '1/3');
select t('a stranger cannot unhide or rename it', :D, $$with x as (update story_highlights set hidden = false, title = 'x' where id = '00000000-0000-0000-0000-0000000000f1' returning 1) select count(*) from x$$, '0');
select t('owner shows it again', :A, $$with x as (update story_highlights set hidden = false where id = '00000000-0000-0000-0000-0000000000f1' returning 1) select count(*) from x$$, '1');
select t('shown again: stranger sees the public saved story once more', :D, $$select count(*) from stories where user_id = '00000000-0000-0000-0000-0000000000a1' and expires_at < now()$$, '1');
-- A story in one hidden and one shown collection stays saved.
select t('owner adds a second, hidden collection', :A, $$with h as (insert into story_highlights(id, user_id, title, hidden) values ('00000000-0000-0000-0000-0000000000f2', auth.uid(), 'Private picks', true) returning 1) select count(*) from h$$, '1');
select t('and puts the public story in it too', :A, $$with i as (insert into story_highlight_items(highlight_id, story_id) values ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-00000000a001') returning 1) select count(*) from i$$, '1');
select t('stranger sees one collection and the story once', :D, $$select (select count(*) from story_highlights) || '/' || (select count(*) from stories where id = '00000000-0000-0000-0000-00000000a001')$$, '1/1');
-- Removing from the profile.
select t('owner removes the followers story from the collection', :A, $$with x as (delete from story_highlight_items where story_id = '00000000-0000-0000-0000-00000000a002' returning 1) select count(*) from x$$, '1');
select t('removed: the follower no longer sees it', :B, $$select count(*) from stories where id = '00000000-0000-0000-0000-00000000a002'$$, '0');
select t('removed: it is still in the owner''s archive', :A, $$select count(*) from stories where id = '00000000-0000-0000-0000-00000000a002' and keep_in_archive$$, '1');
-- Private archive switch.
select t('owner turns the archive off for one story', :A, $$select set_story_archive('00000000-0000-0000-0000-00000000a004', false)$$, '');
select t('the choice is saved', :A, $$select keep_in_archive from stories where id = '00000000-0000-0000-0000-00000000a004'$$, 'false');
select t('owner turns it back on', :A, $$select set_story_archive('00000000-0000-0000-0000-00000000a004', true)$$, '');
select t('the choice is saved again', :A, $$select keep_in_archive from stories where id = '00000000-0000-0000-0000-00000000a004'$$, 'true');
select t('another member cannot change it', :D, $$select set_story_archive('00000000-0000-0000-0000-00000000a004', false)$$, 'ERROR: Story not found');
select t('a visitor cannot call the archive action', null, $$select set_story_archive('00000000-0000-0000-0000-00000000a004', false)$$, 'ERROR: permission denied%');
select t('a deleted story cannot be changed', :A, $$select set_story_archive('00000000-0000-0000-0000-00000000a005', false)$$, 'ERROR: Story not found');
select t('the archive switch changes nothing about who can see a story', :D, $$select count(*) from stories where user_id = '00000000-0000-0000-0000-0000000000a1'$$, '2');
select t('a member cannot edit another member''s story directly', :D, $$with x as (update stories set keep_in_archive = false where user_id = '00000000-0000-0000-0000-0000000000a1' returning 1) select count(*) from x$$, '0');
