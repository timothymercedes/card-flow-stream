\set S1 '50000000-0000-4000-8000-000000000001'
\set HOST 'aaaaaaaa-0000-4000-8000-0000000000aa'
\set BOB 'bbbbbbbb-0000-4000-8000-0000000000bb'
\set CAT 'cccccccc-0000-4000-8000-0000000000cc'
\set PAUSED 'ERROR: Bidding is paused while the host''s video reconnects. Earlier bids are safe.'
-- Bid pause
select public.t('nobody reported: bidding works as before', 'authenticated', :'CAT', $$select (public.place_live_bid('50000000-0000-4000-8000-000000000001', 20)->>'ok')$$, 'true');
select public.t('a viewer cannot report the host''s broadcast down', 'authenticated', :'BOB', $$select public.report_broadcast_health('50000000-0000-4000-8000-000000000001', 'down')::text$$, 'ERROR: Only the host can report this show''s broadcast');
select public.t('a guest cannot report at all', 'anon', null, $$select public.report_broadcast_health('50000000-0000-4000-8000-000000000001', 'down')::text$$, 'ERROR: permission denied for function report_broadcast_health');
select public.t('after the viewer''s attempt bidding still works', 'authenticated', :'BOB', $$select (public.place_live_bid('50000000-0000-4000-8000-000000000001', 30)->>'ok')$$, 'true');
select public.t('an unknown state is refused', 'authenticated', :'HOST', $$select public.report_broadcast_health('50000000-0000-4000-8000-000000000001', 'gone')::text$$, 'ERROR: Unknown broadcast state');
select public.t('host reports the broadcast up', 'authenticated', :'HOST', $$select public.report_broadcast_health('50000000-0000-4000-8000-000000000001', 'up')->>'state'$$, 'up');
select public.t('up: bidding works', 'authenticated', :'CAT', $$select (public.place_live_bid('50000000-0000-4000-8000-000000000001', 40)->>'ok')$$, 'true');
select public.t('host reports the broadcast down', 'authenticated', :'HOST', $$select public.report_broadcast_health('50000000-0000-4000-8000-000000000001', 'down')->>'state'$$, 'down');
select public.t('down: a new bid is refused with the pause message', 'authenticated', :'BOB', $$select (public.place_live_bid('50000000-0000-4000-8000-000000000001', 50)->>'ok')$$, :'PAUSED');
select public.t('down: the refused bid was not recorded', 'postgres', null, $$select count(*)::text from public.live_bids where stream_id='50000000-0000-4000-8000-000000000001' and amount = 50$$, '0');
select public.t('down: the standing bid and bidder are unchanged', 'postgres', null, $$select current_bid::text || ' ' || current_bidder_id::text from public.live_streams where id='50000000-0000-4000-8000-000000000001'$$, '40 cccccccc-0000-4000-8000-0000000000cc');
select public.t('down: all four earlier bids are still recorded', 'postgres', null, $$select count(*)::text from public.live_bids where stream_id='50000000-0000-4000-8000-000000000001'$$, '4');
select public.t('down: members can see that bidding is paused', 'authenticated', :'BOB', $$select public.live_bidding_paused('50000000-0000-4000-8000-000000000001')::text$$, 'true');
select public.t('down: another host''s show is not paused', 'authenticated', :'BOB', $$select (public.place_live_bid('50000000-0000-4000-8000-000000000003', 20)->>'ok')$$, 'true');
select public.t('a second down report keeps the first interruption time', 'authenticated', :'HOST', $$select public.report_broadcast_health('50000000-0000-4000-8000-000000000001', 'down')->>'ok'$$, 'true');
select public.t('host reports up again', 'authenticated', :'HOST', $$select public.report_broadcast_health('50000000-0000-4000-8000-000000000001', 'up')->>'state'$$, 'up');
select public.t('up again: bidding resumes', 'authenticated', :'BOB', $$select (public.place_live_bid('50000000-0000-4000-8000-000000000001', 60)->>'ok')$$, 'true');
select public.t('up again: the interruption time is cleared', 'postgres', null, $$select coalesce(down_since::text,'none') from public.live_broadcast_health where stream_id='50000000-0000-4000-8000-000000000001'$$, 'none');
update public.live_broadcast_health set heartbeat_at = now() - interval '59 seconds' where stream_id = :'S1';
select public.t('silent for 59 seconds: still open', 'authenticated', :'CAT', $$select (public.place_live_bid('50000000-0000-4000-8000-000000000001', 70)->>'ok')$$, 'true');
update public.live_broadcast_health set heartbeat_at = now() - interval '61 seconds' where stream_id = :'S1';
select public.t('host device silent for over a minute: bids are refused', 'authenticated', :'BOB', $$select (public.place_live_bid('50000000-0000-4000-8000-000000000001', 80)->>'ok')$$, :'PAUSED');
select public.t('outside encoder: host marks the show untracked', 'authenticated', 'dddddddd-0000-4000-8000-0000000000dd', $$select public.report_broadcast_health('50000000-0000-4000-8000-000000000002', 'untracked')->>'state'$$, 'untracked');
update public.live_broadcast_health set heartbeat_at = now() - interval '2 hours' where stream_id = '50000000-0000-4000-8000-000000000002';
select public.t('outside encoder: never paused, however old the report', 'authenticated', :'BOB', $$select (public.place_live_bid('50000000-0000-4000-8000-000000000002', 20)->>'ok')$$, 'true');
select public.t('members cannot read the register', 'authenticated', :'BOB', $$select count(*)::text from public.live_broadcast_health$$, 'ERROR: permission denied for table live_broadcast_health');
select public.t('members cannot write the register', 'authenticated', :'HOST', $$with x as (update public.live_broadcast_health set state='up' returning 1) select count(*)::text from x$$, 'ERROR: permission denied for table live_broadcast_health');
select public.t('members cannot mark another show down by writing the register', 'authenticated', :'BOB', $$with x as (insert into public.live_broadcast_health(stream_id,host_id,state) values ('50000000-0000-4000-8000-000000000003','bbbbbbbb-0000-4000-8000-0000000000bb','down') returning 1) select count(*)::text from x$$, 'ERROR: permission denied for table live_broadcast_health');
-- Leave show 1 down for the switch-off checks.
select public.t('host reports down for the switch-off check', 'authenticated', :'HOST', $$select public.report_broadcast_health('50000000-0000-4000-8000-000000000001', 'down')->>'state'$$, 'down');
-- Social links
select public.t('existing identity starts with no links', 'authenticated', :'BOB', $$select social_links::text from public.personal_social_identities where user_id='bbbbbbbb-0000-4000-8000-0000000000bb'$$, '[]');
select public.t('owner saves links', 'authenticated', :'BOB', $$with x as (update public.personal_social_identities set social_links='[{"platform":"instagram","url":"https://instagram.com/bob"}]' where user_id='bbbbbbbb-0000-4000-8000-0000000000bb' returning 1) select count(*)::text from x$$, '1');
select public.t('another member cannot change them', 'authenticated', :'CAT', $$with x as (update public.personal_social_identities set social_links='[]' where user_id='bbbbbbbb-0000-4000-8000-0000000000bb' returning 1) select count(*)::text from x$$, '0');
select public.t('another member cannot read them from the table', 'authenticated', :'CAT', $$select count(*)::text from public.personal_social_identities where user_id='bbbbbbbb-0000-4000-8000-0000000000bb'$$, '0');
select public.t('more than eight links are refused', 'authenticated', :'BOB', $$with x as (update public.personal_social_identities set social_links=(select jsonb_agg(jsonb_build_object('platform','x','url','https://x.com/a'||g)) from generate_series(1,9) g) where user_id='bbbbbbbb-0000-4000-8000-0000000000bb' returning 1) select count(*)::text from x$$, 'ERROR: new row for relation "personal_social_identities" violates check constraint "personal_social_links_shape"');
select public.t('a value that is not a list is refused', 'authenticated', :'BOB', $$with x as (update public.personal_social_identities set social_links='{"a":1}' where user_id='bbbbbbbb-0000-4000-8000-0000000000bb' returning 1) select count(*)::text from x$$, 'ERROR: new row for relation "personal_social_identities" violates check constraint "personal_social_links_shape"');
-- Management shortcuts kept with the account
select public.t('a member keeps Management shortcuts with their own account', 'authenticated', :'BOB', $$with x as (insert into public.member_synced_state(user_id,kind,payload) values ('bbbbbbbb-0000-4000-8000-0000000000bb','mgmt_shortcuts','{"pins":["orders"]}') returning 1) select count(*)::text from x$$, '1');
select public.t('nobody can keep them under another account', 'authenticated', :'CAT', $$with x as (insert into public.member_synced_state(user_id,kind,payload) values ('aaaaaaaa-0000-4000-8000-0000000000aa','mgmt_shortcuts','{"pins":[]}') returning 1) select count(*)::text from x$$, 'ERROR: new row violates row-level security policy for table "member_synced_state"');
select public.t('another member cannot read them', 'authenticated', :'CAT', $$select count(*)::text from public.member_synced_state where kind='mgmt_shortcuts'$$, '0');
select public.t('an unknown kind is still refused', 'authenticated', :'BOB', $$with x as (insert into public.member_synced_state(user_id,kind,payload) values ('bbbbbbbb-0000-4000-8000-0000000000bb','anything','{}') returning 1) select count(*)::text from x$$, 'ERROR: new row for relation "member_synced_state" violates check constraint "member_synced_state_kind"');
select public.t('the earlier saved preference is untouched', 'authenticated', :'BOB', $$select payload::text from public.member_synced_state where kind='home_layout'$$, '{"a": 1}');
