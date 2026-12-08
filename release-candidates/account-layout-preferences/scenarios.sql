\set A '''aaaaaaaa-0000-4000-8000-000000000001'''
\set B '''bbbbbbbb-0000-4000-8000-000000000002'''
\set HOME '''{"order":["stories","community","trending","live","reels","sold","recommended"],"hidden":["sold"]}'''
SELECT public.t('visitor cannot read layouts', 'anon', NULL, 'select count(*) from public.member_layout_preferences', 'ERROR: permission denied%');
SELECT public.t('visitor cannot save a layout', 'anon', NULL, format('with x as (insert into public.member_layout_preferences(user_id, home) values (%L, %L) returning 1) select count(*) from x', :A, :HOME), 'ERROR: permission denied%');
SELECT public.t('member A saves own layout', 'authenticated', :A, format('with x as (insert into public.member_layout_preferences(user_id, home) values (%L, %L) returning 1) select count(*) from x', :A, :HOME), '1');
SELECT public.t('member A cannot save a layout for B', 'authenticated', :A, format('with x as (insert into public.member_layout_preferences(user_id, home) values (%L, %L) returning 1) select count(*) from x', :B, :HOME), 'ERROR: new row violates row-level security%');
SELECT public.t('member A reads own layout back exactly', 'authenticated', :A, 'select home->''hidden''->>0 from public.member_layout_preferences', 'sold');
SELECT public.t('member B sees no layout of A', 'authenticated', :B, 'select count(*) from public.member_layout_preferences', '0');
SELECT public.t('member B cannot change A''s layout', 'authenticated', :B, format('with x as (update public.member_layout_preferences set home = ''{}'' where user_id = %L returning 1) select count(*) from x', :A), '0');
SELECT public.t('member B cannot delete A''s layout', 'authenticated', :B, format('with x as (delete from public.member_layout_preferences where user_id = %L returning 1) select count(*) from x', :A), '0');
SELECT public.t('A''s layout is unchanged after B''s attempts', 'authenticated', :A, 'select home->''hidden''->>0 from public.member_layout_preferences', 'sold');
SELECT public.t('member A cannot hand the row to B', 'authenticated', :A, format('with x as (update public.member_layout_preferences set user_id = %L returning 1) select count(*) from x', :B), 'ERROR: new row violates row-level security%');
SELECT public.t('member A saves again from another device (same row)', 'authenticated', :A, format('with x as (insert into public.member_layout_preferences(user_id, home) values (%L, ''{"order":["community"],"hidden":[]}'') on conflict (user_id) do update set home = excluded.home returning 1) select count(*) from x', :A), '1');
SELECT public.t('still one row for member A', 'service_role', NULL, format('select count(*) from public.member_layout_preferences where user_id = %L', :A), '1');
SELECT public.t('newest save wins', 'authenticated', :A, 'select home->''order''->>0 from public.member_layout_preferences', 'community');
SELECT public.t('layout must be an object', 'authenticated', :A, 'with x as (update public.member_layout_preferences set home = ''[1,2]'' returning 1) select count(*) from x', 'ERROR:%member_layout_home_object%');
SELECT public.t('oversized layout refused', 'authenticated', :A, 'with x as (update public.member_layout_preferences set home = jsonb_build_object(''order'', (select jsonb_agg(md5(g::text)) from generate_series(1, 2000) g)) returning 1) select count(*) from x', 'ERROR:%member_layout_home_object%');
SELECT public.t('oversized navigation refused', 'authenticated', :A, 'with x as (update public.member_layout_preferences set navigation = jsonb_build_object(''pins'', (select jsonb_agg(md5(g::text)) from generate_series(1, 4000) g)) returning 1) select count(*) from x', 'ERROR:%member_layout_navigation_object%');
SELECT public.t('navigation choices save beside the Home layout', 'authenticated', :A, 'with x as (update public.member_layout_preferences set navigation = ''{"pins":["/vault","/offers"]}'' returning 1) select count(*) from x', '1');
SELECT public.t('saving navigation left the Home layout alone', 'authenticated', :A, 'select home->''order''->>0 || ''|'' || (navigation->''pins''->>1) from public.member_layout_preferences', 'community|/offers');
SELECT public.t('member B saves own layout independently', 'authenticated', :B, format('with x as (insert into public.member_layout_preferences(user_id, home) values (%L, %L) returning 1) select count(*) from x', :B, :HOME), '1');
SELECT public.t('each member still sees only their own row', 'authenticated', :B, 'select count(*) || ''|'' || (home->''hidden''->>0) from public.member_layout_preferences group by home', '1|sold');
SELECT public.t('change time moves forward on every save', 'service_role', NULL, format('with o as (update public.member_layout_preferences set updated_at = ''2000-01-01'' where user_id = %L returning 1), n as (select count(*) c from o) select c from n', :B), '1');
SELECT public.t('change time is stamped by the database, not the caller', 'service_role', NULL, format('select (updated_at > now() - interval ''1 minute'')::text from public.member_layout_preferences where user_id = %L', :B), 'true');
SELECT public.t('member A resets to the default layout', 'authenticated', :A, 'with x as (delete from public.member_layout_preferences returning 1) select count(*) from x', '1');
SELECT public.t('reset removed only A''s row', 'service_role', NULL, 'select count(*) from public.member_layout_preferences', '1');
SELECT public.t('members cannot empty the table', 'authenticated', :A, 'truncate public.member_layout_preferences', 'ERROR: permission denied%');
