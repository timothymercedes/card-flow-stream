-- Rehearsal seed. Never run against the shared database.
create table public.t_results (n serial primary key, name text, ok boolean, got text);
grant all on public.t_results to public; grant all on sequence public.t_results_n_seq to public;
create function public.t(_name text, _who text, _sql text, _want text) returns void language plpgsql as $$
declare got text;
begin
  begin
    if _who is null then execute 'set local role service_role';
    elsif _who = 'anon' then execute 'set local role anon'; perform set_config('request.jwt.claims', '{}', true);
    else perform set_config('request.jwt.claims', json_build_object('sub', _who, 'role', 'authenticated')::text, true); execute 'set local role authenticated'; end if;
    execute 'with r as (' || _sql || ') select coalesce((select string_agg(x, ''|'') from (select (select e.value #>> ''{}'' from jsonb_each(to_jsonb(r)) e limit 1) as x from r) q), ''NONE'')' into got;
  exception when others then got := 'ERROR: ' || sqlerrm; end;
  reset role; perform set_config('request.jwt.claims', '', true);
  insert into public.t_results(name, ok, got) values (_name, got like _want, got);
end $$;
alter table public.profiles disable trigger user; alter table public.live_streams disable trigger user;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000a2'), ('00000000-0000-0000-0000-0000000000b1'), ('00000000-0000-0000-0000-0000000000b2'), ('00000000-0000-0000-0000-0000000000b3'), ('00000000-0000-0000-0000-0000000000d1'), ('00000000-0000-0000-0000-0000000000d2');
insert into public.profiles (id, username) values ('00000000-0000-0000-0000-0000000000a1', 'host'), ('00000000-0000-0000-0000-0000000000a2', 'hosttwo'), ('00000000-0000-0000-0000-0000000000b1', 'v1'), ('00000000-0000-0000-0000-0000000000b2', 'v2'), ('00000000-0000-0000-0000-0000000000b3', 'v3'), ('00000000-0000-0000-0000-0000000000d1', 'owner'), ('00000000-0000-0000-0000-0000000000d2', 'support') on conflict (id) do update set username = excluded.username;
insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000d1', 'owner'), ('00000000-0000-0000-0000-0000000000d2', 'support');
-- e0 started before recording began; e1 and e2 start after it; e3 has already ended.
insert into public.live_streams (id, seller_id, title, status, mode, started_at, ended_at) values
 ('00000000-0000-0000-0000-0000000000e0', '00000000-0000-0000-0000-0000000000a1', 'Old show', 'ended', 'auction', now() - interval '2 days', now() - interval '47 hours'),
 ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000a1', 'Flex', 'live', 'show_off', now() + interval '1 second', null),
 ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000a2', 'Quiet show', 'live', 'auction', now() + interval '1 second', null),
 ('00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000a1', 'Ended show', 'ended', 'auction', now() + interval '1 second', now() + interval '2 seconds');
alter table public.profiles enable trigger user; alter table public.live_streams enable trigger user;
