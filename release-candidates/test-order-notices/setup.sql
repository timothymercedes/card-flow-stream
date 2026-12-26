-- Rehearsal seed. Never run against the shared database.
create table public.t_results (n serial primary key, name text, ok boolean, got text);
grant all on public.t_results to public; grant all on sequence public.t_results_n_seq to public;
create function public.t(_name text, _sql text, _want text) returns void language plpgsql as $$
declare got text;
begin
  begin
    execute 'set local role service_role';
    execute 'with r as (' || _sql || ') select coalesce((select string_agg(x, ''|'') from (select (select e.value #>> ''{}'' from jsonb_each(to_jsonb(r)) e limit 1) as x from r) q), ''NONE'')' into got;
  exception when others then got := 'ERROR: ' || sqlerrm; end;
  reset role;
  insert into public.t_results(name, ok, got) values (_name, got = _want, got);
end $$;
-- The structure copy predates orders.cancel_reason, which the shared database has (read Dec 26 2026).
alter table public.orders add column if not exists cancel_reason text;
alter table public.orders disable trigger user; alter table public.profiles disable trigger user;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000b1');
insert into public.profiles (id, username) values ('00000000-0000-0000-0000-0000000000a1', 'sellerone'), ('00000000-0000-0000-0000-0000000000b1', 'buyerone') on conflict (id) do update set username = excluded.username;
insert into public.live_streams (id, seller_id, title, status) values ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000a1', 'Show', 'ended');
-- 1xx: genuine orders (another member bought). 2xx: test fixtures (own buyer and seller, no listing, no show).
-- 3xx: the seller's own account on both sides but tied to a show, so it is NOT treated as a fixture.
insert into public.orders (id, buyer_id, seller_id, stream_id, title, amount, shipping_amount, ship_name, ship_address, ship_city, ship_zip, status, payment_status, created_at)
select ('00000000-0000-0000-0000-000000000' || k)::uuid, case when k like '1%' then '00000000-0000-0000-0000-0000000000b1' else '00000000-0000-0000-0000-0000000000a1' end::uuid, '00000000-0000-0000-0000-0000000000a1',
  case when k like '3%' then '00000000-0000-0000-0000-0000000000e1'::uuid end, case when k like '1%' then 'Real ' when k like '2%' then 'Sandbox regression ' else 'Show item ' end || k, 10, 0, 'B', '1 St', 'Buffalo', '14201', 'pending', 'awaiting_payment',
  case when k like '%4' then now() - interval '2 days' else now() end
from unnest(array['101','102','103','104','201','202','203','204','301']) k;
alter table public.orders enable trigger user; alter table public.profiles enable trigger user;
insert into public.notification_preferences (user_id) select id from auth.users on conflict do nothing;
