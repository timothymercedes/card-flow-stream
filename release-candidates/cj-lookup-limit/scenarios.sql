\set A '''00000000-0000-0000-0000-0000000000a1'''
\set B '''00000000-0000-0000-0000-0000000000a2'''
\set M '''00000000-0000-0000-0000-0000000000a3'''
insert into auth.users (id) values (:A), (:B), (:M) on conflict do nothing;
insert into public.user_roles (user_id, role) values (:A, 'admin'), (:B, 'owner') on conflict do nothing;
select t('a visitor cannot count a lookup', 'anon', $$select public.cj_lookup_take()::text$$, 'ERROR: permission denied%');
select t('a member without a staff role is refused', :M, $$select public.cj_lookup_take()::text$$, 'ERROR: Staff access required');
select t('a member cannot read the counters', :A, $$select count(*)::text from public.cj_lookup_usage$$, 'ERROR: permission denied%');
select t('a member cannot write the counters', :A, $$insert into public.cj_lookup_usage (user_id, hour_start, used) values ('00000000-0000-0000-0000-0000000000a1', now(), 0) returning 'ok'$$, 'ERROR: permission denied%');
select t('the first lookup is allowed with 119 left', :A, $$select (r->>'allowed') || ':' || (r->>'remaining') from (select public.cj_lookup_take() r) x$$, 'true:119');
select t('of the next 125 lookups exactly 119 are allowed', :A, $$select count(*) filter (where ok)::text from (select (public.cj_lookup_take()->>'allowed')::boolean ok from generate_series(1,125)) x$$, '119');
select t('the 121st and later are refused with nothing left', :A, $$select (r->>'allowed') || ':' || (r->>'remaining') from (select public.cj_lookup_take() r) x$$, 'false:0');
select t('the counter stops at 120', null, $$select used::text from public.cj_lookup_usage where user_id = '00000000-0000-0000-0000-0000000000a1'$$, '120');
select t('another staff member is unaffected', :B, $$select (r->>'allowed') || ':' || (r->>'remaining') from (select public.cj_lookup_take() r) x$$, 'true:119');
update public.cj_lookup_usage set hour_start = hour_start - interval '1 hour' where user_id = :A;
select t('the next hour starts a fresh allowance', :A, $$select (r->>'allowed') || ':' || (r->>'remaining') from (select public.cj_lookup_take() r) x$$, 'true:119');
update public.cj_lookup_usage set hour_start = hour_start - interval '40 days' where user_id = :B;
select t('old counters are tidied on the next lookup', :B, $$select (public.cj_lookup_take()->>'allowed')$$, 'true');
select t('only the current hour remains for that staff member', null, $$select count(*)::text from public.cj_lookup_usage where user_id = '00000000-0000-0000-0000-0000000000a2'$$, '1');
