-- Rehearsal helpers and seed. Never run against the shared database.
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
alter table public.profiles disable trigger user;
insert into auth.users (id) values ('00000000-0000-0000-0000-000000000011'), ('00000000-0000-0000-0000-000000000012'), ('00000000-0000-0000-0000-000000000013'), ('00000000-0000-0000-0000-000000000014');
insert into public.profiles (id, username, is_seller, seller_status) values
 ('00000000-0000-0000-0000-000000000011', 'approvedone', true, 'approved'),
 ('00000000-0000-0000-0000-000000000012', 'approvedtwo', true, 'approved'),
 ('00000000-0000-0000-0000-000000000013', 'pendingshop', true, 'pending'),
 ('00000000-0000-0000-0000-000000000014', 'buyeronly', false, 'none')
on conflict (id) do update set username = excluded.username, is_seller = excluded.is_seller, seller_status = excluded.seller_status;
