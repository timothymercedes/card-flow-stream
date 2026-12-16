-- Rehearsal only (throwaway database).
create function public.as_member(_who uuid, _sql text) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _who, 'role', 'authenticated')::text, true);
  begin set local role authenticated; execute _sql into v; exception when others then v := 'refused'; end;
  reset role; perform set_config('request.jwt.claims', '', true);
  return v;
end $$;
create function public.no_of(_name text) returns integer language sql stable as $$ select member_no from public.early_members where user_id = public.uid(_name) $$;

-- the classifications
select ck('numbers 1-50 are Original 50, 51-100 Pioneer 100, 101-200 Elite 200, 201-500 First 500, 501-1,000 First 1,000',
  (select string_agg(early_member_tier(n), ',' order by n) from unnest(array[1,50,51,100,101,200,201,500,501,1000]) n),
  'original_50,original_50,pioneer_100,pioneer_100,elite_200,elite_200,first_500,first_500,first_1000,first_1000');
select ck('no classification exists below 1 or above 1,000', coalesce(early_member_tier(0), 'none') || '/' || coalesce(early_member_tier(1001), 'none'), 'none/none');

-- existing accounts, as on the site: demonstration accounts first, then the Owner, members, internal accounts
select mk_user('demo1', '2026-04-23', false), mk_user('demo2', '2026-04-23', false);
select mk_user('owner', '2026-05-04 03:00'), mk_user('tyler', '2026-05-04 18:30'), mk_user('staff1', '2026-05-04 18:50'), mk_user('reviewer', '2026-05-29'), mk_user('robot', '2026-11-11', false),
       mk_user('emailtest', '2026-11-12'), mk_user('anita', '2026-11-16'), mk_user('official', '2026-11-30'), mk_user('markia', '2026-12-06');
insert into public.user_roles (user_id, role) values (uid('owner'), 'owner'), (uid('staff1'), 'admin');
select ck('nobody has a number before the Owner opens the collection', (select count(*) from early_members), 0::bigint);
select ck('a member cannot claim a number before it is open', as_member(uid('tyler'), 'select coalesce(public.early_member_check()::text, ''none'')'), 'none');

-- only the Owner prepares and opens it
select ck('an Administrator cannot exclude an account', early_member_exclude(uid('staff1'), uid('reviewer'), 'internal_test')->>'reason', 'owner_only');
select ck('an Administrator cannot open the collection', early_member_open(uid('staff1'))->>'reason', 'owner_only');
select ck('the Owner excludes internal, test and official accounts', (early_member_exclude(uid('owner'), uid('reviewer'), 'internal_test')->>'ok') || (early_member_exclude(uid('owner'), uid('emailtest'), 'internal_test', 'owner email test')->>'ok') || (early_member_exclude(uid('owner'), uid('official'), 'official_account')->>'ok'), 'truetruetrue');
select ck('an unknown exclusion reason is refused', early_member_exclude(uid('owner'), uid('anita'), 'disliked')->>'reason', 'unknown_reason');
select ck('the Owner opens it and existing members are numbered', early_member_open(uid('owner'))->>'assigned', '5');
select ck('numbers follow the original registration order', (select string_agg(t.name, ',' order by m.member_no) from early_members m join t_users t on t.id = m.user_id), 'owner,tyler,staff1,anita,markia');
select ck('unconfirmed, internal, test and official accounts hold no number', (select count(*) from early_members m join t_users t on t.id = m.user_id where t.name in ('demo1','demo2','reviewer','robot','emailtest','official')), 0::bigint);
select ck('opening twice changes nothing', (early_member_open(uid('owner'))->>'reason') || '/' || (select count(*) from early_members), 'already_open/5');
select ck('every existing member is recorded as an existing member with the real registration date', (select bool_and(basis = 'existing_member' and registered_at = u.created_at) from early_members m join auth.users u on u.id = m.user_id), true);

-- new registrations continue the count
select mk_user('newgoogle', now());
select ck('a new confirmed registration takes the next number at once', no_of('newgoogle'), 6);
select mk_user('newemail', now(), false);
select ck('an unconfirmed registration has no number yet', no_of('newemail'), null::integer);
select mk_user('later', now());
update auth.users set email_confirmed_at = now() where id = uid('newemail');
select ck('once confirmed, the member receives the next free number on signing in', as_member(uid('newemail'), 'select public.early_member_check()::text'), '8');
select ck('asking again returns the same number: one badge per account', as_member(uid('newemail'), 'select public.early_member_check()::text') || '/' || early_member_assign(uid('newemail')) || '/' || (select count(*) from early_members where user_id = uid('newemail')), '8/8/1');
update public.profiles set username = 'renamed_tyler' where id = uid('tyler');
select ck('a username change keeps the badge and number', no_of('tyler'), 2);
select ck('an excluded account that signs in still gets nothing', as_member(uid('emailtest'), 'select coalesce(public.early_member_check()::text, ''none'')'), 'none');
select ck('a visitor who is not signed in gets nothing', (select early_member_check()), null::integer);

-- what the public sees
select ck('anyone can read the badge, number and classification of given accounts', (select string_agg(member_no || ':' || tier, ',' order by member_no) from early_member_badges(array[uid('owner'), uid('anita'), uid('official')])), '1:original_50,4:original_50');
select ck('a signed-in member reads badges through the same list', as_member(uid('anita'), format('select count(*)::text from public.early_member_badges(array[%L::uuid])', uid('tyler'))), '1');
select ck('the profile badge reads "Original 50 · #2"', (select label from get_profile_badges(uid('tyler')) where tier = 'early_member'), 'Original 50 · #2');
select ck('it sits beside the staff badge', (select string_agg(tier, ',' order by tier) from get_profile_badges(uid('owner'))), 'early_member,staff');
select ck('an account without a number shows no Early Member badge', (select count(*) from get_profile_badges(uid('official')) where tier = 'early_member'), 0::bigint);

-- nobody can manipulate, award or transfer
select refused('a member cannot read the directory', 'authenticated', 'select * from public.early_members');
select refused('a visitor cannot read the directory', 'anon', 'select * from public.early_members');
select refused('a member cannot read the history', 'authenticated', 'select * from public.early_member_events');
select refused('a member cannot read the exclusion list', 'authenticated', 'select * from public.early_member_exclusions');
select refused('a member cannot insert a badge', 'authenticated', format('insert into public.early_members (member_no, user_id, tier, registered_at, basis) values (900, %L, ''first_1000'', now(), ''registration'')', uid('robot')));
select refused('a member cannot give a number to an account', 'authenticated', format('select public.early_member_assign(%L)', uid('robot')));
select refused('a member cannot open, exclude or revoke', 'authenticated', format('select public.early_member_revoke(%L, 1, ''fraud'')', uid('owner')));
select refused('a visitor cannot ask for a number', 'anon', 'select public.early_member_check()');
select refused('even the server cannot write a badge directly', 'service_role', format('insert into public.early_members (member_no, user_id, tier, registered_at, basis) values (901, %L, ''first_1000'', now(), ''registration'')', uid('robot')));
select refused('a number cannot be transferred to another account, by anyone', 'postgres', format('update public.early_members set user_id = %L where member_no = 2', uid('robot')));
select refused('a number cannot be renumbered', 'postgres', 'update public.early_members set member_no = 999 where member_no = 2');
select refused('a badge cannot be deleted', 'postgres', 'delete from public.early_members where member_no = 2');
select refused('history cannot be edited', 'postgres', 'update public.early_member_events set details = ''{}''');
select refused('history cannot be deleted', 'postgres', 'delete from public.early_member_events');

-- fraud found later: the badge closes, the number is never reused
select ck('an Administrator cannot revoke', early_member_revoke(uid('staff1'), 7, 'fraud')->>'reason', 'owner_only');
select ck('the Owner closes a badge for confirmed fraud', early_member_revoke(uid('owner'), 7, 'fraud')->>'ok', 'true');
select ck('the closed badge is no longer shown', (select count(*) from early_member_badges(array[uid('later')])) || '/' || (select count(*) from get_profile_badges(uid('later')) where tier = 'early_member'), '0/0');
select mk_user('afterfraud', now());
select ck('the next member takes a new number, never the closed one', no_of('afterfraud'), 9);
select ck('the closed account cannot come back for another number', as_member(uid('later'), 'select coalesce(public.early_member_check()::text, ''none'')'), 'none');
select refused('a closed record cannot be reopened or edited', 'postgres', 'update public.early_members set revoked_at = null where member_no = 7');
select ck('every step is in the history', (select string_agg(event || ':' || n, ',' order by event) from (select event, count(*) n from early_member_events group by event) e), 'assigned:9,excluded:3,opened:1,revoked:1');

-- registrations are never blocked
alter table public.early_members add constraint t_break check (member_no < 10);
select mk_user('unblocked', now());
select ck('a fault while numbering never blocks a registration', (select count(*) from public.profiles where id = uid('unblocked')) || '/' || coalesce(no_of('unblocked')::text, 'none'), '1/none');
alter table public.early_members drop constraint t_break;
