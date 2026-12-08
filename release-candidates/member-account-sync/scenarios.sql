\set A '''aaaaaaaa-0000-4000-8000-000000000001'''
\set B '''bbbbbbbb-0000-4000-8000-000000000002'''
\set S 'public.member_synced_state'
\set I 'public.member_saved_items'
SELECT public.t('visitor cannot read synced state', 'anon', NULL, 'select count(*) from public.member_synced_state', 'ERROR: permission denied%');
SELECT public.t('visitor cannot read saved items', 'anon', NULL, 'select count(*) from public.member_saved_items', 'ERROR: permission denied%');
SELECT public.t('visitor cannot save state', 'anon', NULL, format('with x as (insert into public.member_synced_state(user_id,kind,payload) values (%L,''activity'',''{}'') returning 1) select count(*) from x', :A), 'ERROR: permission denied%');
SELECT public.t('visitor cannot bookmark', 'anon', NULL, format('with x as (insert into public.member_saved_items values (%L,''hub'',''p1'') returning 1) select count(*) from x', :A), 'ERROR: permission denied%');
SELECT public.t('A saves a home layout', 'authenticated', :A, format('with x as (insert into public.member_synced_state(user_id,kind,payload) values (%L,''home_layout'',''{"order":["stories"],"hidden":["sold"]}'') returning 1) select count(*) from x', :A), '1');
SELECT public.t('A saves collections', 'authenticated', :A, format('with x as (insert into public.member_synced_state(user_id,kind,payload) values (%L,''saved_collections'',''[{"id":"c1","name":"Grails","itemKeys":[]}]'') returning 1) select count(*) from x', :A), '1');
SELECT public.t('A cannot save state for B', 'authenticated', :A, format('with x as (insert into public.member_synced_state(user_id,kind,payload) values (%L,''activity'',''{}'') returning 1) select count(*) from x', :B), 'ERROR: new row violates row-level security%');
SELECT public.t('unknown kind refused', 'authenticated', :A, format('with x as (insert into public.member_synced_state(user_id,kind,payload) values (%L,''roles'',''{}'') returning 1) select count(*) from x', :A), 'ERROR: new row%violates check constraint "member_synced_state_kind"%');
SELECT public.t('plain text payload refused', 'authenticated', :A, format('with x as (insert into public.member_synced_state(user_id,kind,payload) values (%L,''activity'',''"x"'') returning 1) select count(*) from x', :A), 'ERROR: new row%violates check constraint "member_synced_state_shape"%');
SELECT public.t('oversized payload refused', 'authenticated', :A, format('with x as (insert into public.member_synced_state(user_id,kind,payload) select %L,''activity'', jsonb_build_object(''viewed'', (select jsonb_agg(md5(g::text)||md5((g*7)::text)) from generate_series(1,4000) g)) returning 1) select count(*) from x', :A), 'ERROR: new row%violates check constraint "member_synced_state_size"%');
SELECT public.t('A reads own layout back exactly', 'authenticated', :A, 'select payload->''hidden''->>0 from public.member_synced_state where kind = ''home_layout''', 'sold');
SELECT public.t('A has exactly two rows', 'authenticated', :A, 'select count(*) from public.member_synced_state', '2');
SELECT public.t('B sees nothing of A', 'authenticated', :B, 'select count(*) from public.member_synced_state', '0');
SELECT public.t('B cannot change A''s state', 'authenticated', :B, format('with x as (update public.member_synced_state set payload = ''{}'' where user_id = %L returning 1) select count(*) from x', :A), '0');
SELECT public.t('B cannot erase A''s state', 'authenticated', :B, format('with x as (delete from public.member_synced_state where user_id = %L returning 1) select count(*) from x', :A), '0');
SELECT public.t('A cannot hand a row to B', 'authenticated', :A, format('with x as (update public.member_synced_state set user_id = %L returning 1) select count(*) from x', :B), 'ERROR: new row violates row-level security%');
SELECT public.t('A changes own layout', 'authenticated', :A, 'with x as (update public.member_synced_state set payload = ''{"order":["community"],"hidden":[]}'' where kind = ''home_layout'' returning 1) select count(*) from x', '1');
SELECT public.t('change is stamped', 'authenticated', :A, 'select (updated_at >= created_at)::text from public.member_synced_state where kind = ''home_layout''', 'true');
SELECT public.t('A''s state intact after B''s attempts', 'authenticated', :A, 'select payload->''order''->>0 from public.member_synced_state where kind = ''home_layout''', 'community');
SELECT public.t('A erases own history', 'authenticated', :A, 'with x as (delete from public.member_synced_state where kind = ''saved_collections'' returning 1) select count(*) from x', '1');
SELECT public.t('A bookmarks a PB Hub product', 'authenticated', :A, format('with x as (insert into public.member_saved_items values (%L,''hub'',''11111111-1111-4111-8111-111111111111'') returning 1) select count(*) from x', :A), '1');
SELECT public.t('A bookmarks a Reel', 'authenticated', :A, format('with x as (insert into public.member_saved_items values (%L,''reel'',''r-1'') returning 1) select count(*) from x', :A), '1');
SELECT public.t('same bookmark twice refused', 'authenticated', :A, format('with x as (insert into public.member_saved_items values (%L,''reel'',''r-1'') returning 1) select count(*) from x', :A), 'ERROR: duplicate key%');
SELECT public.t('A cannot bookmark for B', 'authenticated', :A, format('with x as (insert into public.member_saved_items values (%L,''hub'',''p1'') returning 1) select count(*) from x', :B), 'ERROR: new row violates row-level security%');
SELECT public.t('unknown division refused', 'authenticated', :A, format('with x as (insert into public.member_saved_items values (%L,''orders'',''p1'') returning 1) select count(*) from x', :A), 'ERROR: new row%violates check constraint "member_saved_items_source"%');
SELECT public.t('unsafe id refused', 'authenticated', :A, format('with x as (insert into public.member_saved_items values (%L,''hub'',''../x y'') returning 1) select count(*) from x', :A), 'ERROR: new row%violates check constraint "member_saved_items_id"%');
SELECT public.t('bookmarks cannot be edited', 'authenticated', :A, 'with x as (update public.member_saved_items set source = ''vault'' returning 1) select count(*) from x', 'ERROR: permission denied%');
SELECT public.t('B sees none of A''s bookmarks', 'authenticated', :B, 'select count(*) from public.member_saved_items', '0');
SELECT public.t('B cannot remove A''s bookmark', 'authenticated', :B, format('with x as (delete from public.member_saved_items where user_id = %L returning 1) select count(*) from x', :A), '0');
SELECT public.t('B can save the same item privately', 'authenticated', :B, format('with x as (insert into public.member_saved_items values (%L,''reel'',''r-1'') returning 1) select count(*) from x', :B), '1');
SELECT public.t('A still has two bookmarks', 'authenticated', :A, 'select count(*) from public.member_saved_items', '2');
SELECT public.t('A removes own bookmark', 'authenticated', :A, 'with x as (delete from public.member_saved_items where source = ''reel'' returning 1) select count(*) from x', '1');
