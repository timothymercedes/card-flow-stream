\set H '00000000-0000-0000-0000-0000000000a1'
\set V1 '00000000-0000-0000-0000-0000000000b1'
\set V2 '00000000-0000-0000-0000-0000000000b2'
\set V3 '00000000-0000-0000-0000-0000000000b3'
\set OWNER '00000000-0000-0000-0000-0000000000d1'
\set SUPPORT '00000000-0000-0000-0000-0000000000d2'
\set S1 '00000000-0000-0000-0000-0000000000e1'
select t('a broadcast with no viewers yet answers zero, not unknown', '00000000-0000-0000-0000-0000000000a2', $$select broadcast_viewer_stats('00000000-0000-0000-0000-0000000000e2')::text$$, '{"guests": 0, "recorded": true, "peak_viewers": 0, "unique_viewers": 0}');
select t('a broadcast from before recording began answers not recorded', :'H', $$select broadcast_viewer_stats('00000000-0000-0000-0000-0000000000e0')::text$$, '{"recorded": false}');
select t('the host joining their own broadcast is not a viewer', :'H', $$insert into live_stream_presence (stream_id, user_id, username) values ('00000000-0000-0000-0000-0000000000e1', auth.uid(), 'host') returning 1$$, '1');
select t('host only: still zero viewers', :'H', $$select broadcast_viewer_stats('00000000-0000-0000-0000-0000000000e1')->>'unique_viewers'$$, '0');
select t('first viewer joins', :'V1', $$insert into live_stream_presence (stream_id, user_id, username) values ('00000000-0000-0000-0000-0000000000e1', auth.uid(), 'v1') returning 1$$, '1');
select t('second viewer joins', :'V2', $$insert into live_stream_presence (stream_id, user_id, username) values ('00000000-0000-0000-0000-0000000000e1', auth.uid(), 'v2') returning 1$$, '1');
select t('two unique viewers, two at once', :'H', $$select (broadcast_viewer_stats('00000000-0000-0000-0000-0000000000e1')->>'unique_viewers') || ':' || (broadcast_viewer_stats('00000000-0000-0000-0000-0000000000e1')->>'peak_viewers')$$, '2:2');
select t('an ordinary heartbeat records nothing new', :'V1', $$update live_stream_presence set last_seen_at = now() where stream_id = '00000000-0000-0000-0000-0000000000e1' and user_id = auth.uid() returning 1$$, '1');
select t('after the heartbeat the totals are unchanged', :'H', $$select (broadcast_viewer_stats('00000000-0000-0000-0000-0000000000e1')->>'unique_viewers') || ':' || (broadcast_viewer_stats('00000000-0000-0000-0000-0000000000e1')->>'peak_viewers')$$, '2:2');
select t('both viewers leave (their presence rows are deleted, as the app does)', null, $$delete from live_stream_presence where stream_id = '00000000-0000-0000-0000-0000000000e1' and user_id <> '00000000-0000-0000-0000-0000000000a1' returning 1$$, '1|1');
select t('the totals survive the viewers leaving', :'H', $$select (broadcast_viewer_stats('00000000-0000-0000-0000-0000000000e1')->>'unique_viewers') || ':' || (broadcast_viewer_stats('00000000-0000-0000-0000-0000000000e1')->>'peak_viewers')$$, '2:2');
select t('a third viewer joins alone', :'V3', $$insert into live_stream_presence (stream_id, user_id, username) values ('00000000-0000-0000-0000-0000000000e1', auth.uid(), 'v3') returning 1$$, '1');
select t('three unique viewers; the highest at one moment stays two', :'H', $$select (broadcast_viewer_stats('00000000-0000-0000-0000-0000000000e1')->>'unique_viewers') || ':' || (broadcast_viewer_stats('00000000-0000-0000-0000-0000000000e1')->>'peak_viewers')$$, '3:2');
select t('a returning viewer is not counted twice', :'V1', $$insert into live_stream_presence (stream_id, user_id, username) values ('00000000-0000-0000-0000-0000000000e1', auth.uid(), 'v1') on conflict (stream_id, user_id) do update set last_seen_at = now() returning 1$$, '1');
select t('three unique viewers, two at once', :'H', $$select (broadcast_viewer_stats('00000000-0000-0000-0000-0000000000e1')->>'unique_viewers') || ':' || (broadcast_viewer_stats('00000000-0000-0000-0000-0000000000e1')->>'peak_viewers')$$, '3:2');
select t('a viewer whose heartbeat stopped over a minute ago is not counted as watching', null, $$update live_stream_presence set last_seen_at = now() - interval '5 minutes' where stream_id = '00000000-0000-0000-0000-0000000000e1' and user_id in ('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000b3') returning 1$$, '1|1');
select t('second viewer comes back while the others are idle', :'V2', $$insert into live_stream_presence (stream_id, user_id, username) values ('00000000-0000-0000-0000-0000000000e1', auth.uid(), 'v2') on conflict (stream_id, user_id) do update set last_seen_at = now() returning 1$$, '1');
select t('idle viewers did not raise the highest number', :'H', $$select broadcast_viewer_stats('00000000-0000-0000-0000-0000000000e1')->>'peak_viewers'$$, '2');
select t('a viewer returning after more than a minute away is counted as watching again', :'V1', $$update live_stream_presence set last_seen_at = now() where stream_id = '00000000-0000-0000-0000-0000000000e1' and user_id = auth.uid() returning 1$$, '1');
select t('first seen time is kept when a viewer returns', null, $$select count(*)::text from live_stream_attendance where stream_id = '00000000-0000-0000-0000-0000000000e1' and role = 'viewer' and last_seen_at >= first_seen_at$$, '3');
select t('a guest joins the stage', null, $$insert into stream_collab_participants (stream_id, user_id, username) values ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000b1', 'v1') returning 1$$, '1');
select t('the host on stage is not a guest', null, $$insert into stream_collab_participants (stream_id, user_id, username) values ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000a1', 'host') returning 1$$, '1');
select t('the guest leaves the stage', null, $$delete from stream_collab_participants where user_id = '00000000-0000-0000-0000-0000000000b1' returning 1$$, '1');
select t('the guest joins again', null, $$insert into stream_collab_participants (stream_id, user_id, username) values ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000b1', 'v1') returning 1$$, '1');
select t('one guest is recorded, once', :'H', $$select broadcast_viewer_stats('00000000-0000-0000-0000-0000000000e1')->>'guests'$$, '1');
select t('a guest is still one of the unique viewers, not an extra one', :'H', $$select broadcast_viewer_stats('00000000-0000-0000-0000-0000000000e1')->>'unique_viewers'$$, '3');
select t('nothing is recorded for a broadcast that has ended', :'V1', $$insert into live_stream_presence (stream_id, user_id, username) values ('00000000-0000-0000-0000-0000000000e3', auth.uid(), 'v1') returning 1$$, '1');
select t('ended broadcast: no attendance was added', null, $$select count(*)::text from live_stream_attendance where stream_id = '00000000-0000-0000-0000-0000000000e3'$$, '0');
select t('a viewer cannot read a broadcast''s totals', :'V1', $$select coalesce(broadcast_viewer_stats('00000000-0000-0000-0000-0000000000e1')::text, 'refused')$$, 'refused');
select t('a signed-out visitor cannot run the read', 'anon', $$select coalesce(broadcast_viewer_stats('00000000-0000-0000-0000-0000000000e1')::text, 'refused')$$, 'ERROR:%permission denied%');
select t('Support staff cannot read the totals', :'SUPPORT', $$select coalesce(broadcast_viewer_stats('00000000-0000-0000-0000-0000000000e1')::text, 'refused')$$, 'refused');
select t('the Owner can read the totals', :'OWNER', $$select broadcast_viewer_stats('00000000-0000-0000-0000-0000000000e1')->>'unique_viewers'$$, '3');
select t('a browser cannot read who attended', :'H', $$select count(*)::text from live_stream_attendance$$, 'ERROR:%permission denied%');
select t('a browser cannot write attendance', :'V1', $$insert into live_stream_attendance (stream_id, user_id) values ('00000000-0000-0000-0000-0000000000e1', auth.uid()) returning 1$$, 'ERROR:%permission denied%');
select t('a browser cannot change the highest number', :'H', $$update live_stream_stats set peak_viewers = 999 returning 1$$, 'ERROR:%permission denied%');
select t('a browser cannot move the recording start date', :'H', $$update broadcast_stats_settings set tracking_since = now() - interval '1 year' returning 1$$, 'ERROR:%permission denied%');
select t('a browser cannot call the recording steps directly', :'V1', $$select record_stream_guest()::text$$, 'ERROR:%');
select t('an unknown broadcast answers nothing', :'H', $$select coalesce(broadcast_viewer_stats('00000000-0000-0000-0000-00000000ffff')::text, 'refused')$$, 'refused');
select t('another host cannot read this host''s totals', '00000000-0000-0000-0000-0000000000a2', $$select coalesce(broadcast_viewer_stats('00000000-0000-0000-0000-0000000000e1')::text, 'refused')$$, 'refused');
