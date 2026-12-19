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
alter table public.orders disable trigger user; alter table public.profiles disable trigger user; alter table public.live_streams disable trigger user; alter table public.auction_queue disable trigger user;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000b1');
insert into public.profiles (id, username) values ('00000000-0000-0000-0000-0000000000a1', 'sellerone'), ('00000000-0000-0000-0000-0000000000b1', 'buyerone') on conflict (id) do update set username = excluded.username;
insert into public.live_streams (id, seller_id, title, status, ended_at) values
 ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000a1', 'Ended 40 minutes ago', 'ended', now() - interval '40 minutes'),
 ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000a1', 'Ended 5 minutes ago', 'ended', now() - interval '5 minutes'),
 ('00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000a1', 'Ended 2 hours ago', 'ended', now() - interval '2 hours');
insert into public.orders (id, buyer_id, seller_id, stream_id, title, amount, shipping_amount, ship_name, ship_address, ship_city, ship_zip, status, payment_status, paid_at) values
 ('00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000e1', 'Charizard', 12.8, 0.8, 'B', '1 St', 'Buffalo', '14201', 'pending', 'awaiting_payment', null),
 ('00000000-0000-0000-0000-000000000102', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000e3', 'Blastoise', 9.8, 0.8, 'B', '1 St', 'Buffalo', '14201', 'pending', 'failed', null),
 ('00000000-0000-0000-0000-000000000103', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000e2', 'Venusaur', 5.8, 0.8, 'B', '1 St', 'Buffalo', '14201', 'pending', 'awaiting_payment', null),
 ('00000000-0000-0000-0000-000000000104', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000e1', 'Pikachu', 3.8, 0.8, 'B', '1 St', 'Buffalo', '14201', 'pending', 'paid', now()),
 ('00000000-0000-0000-0000-000000000105', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000e1', 'Mewtwo', 7.8, 0.8, 'B', '1 St', 'Buffalo', '14201', 'pending', 'awaiting_payment', null),
 ('00000000-0000-0000-0000-000000000106', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', null, 'Marketplace item', 4, 0.8, 'B', '1 St', 'Buffalo', '14201', 'pending', 'awaiting_payment', null),
 ('00000000-0000-0000-0000-000000000108', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000e2', 'Gengar', 6.8, 0.8, 'B', '1 St', 'Buffalo', '14201', 'pending', 'awaiting_payment', null),
 ('00000000-0000-0000-0000-000000000107', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000e1', 'Ad hoc item', 2.8, 0.8, 'B', '1 St', 'Buffalo', '14201', 'pending', 'awaiting_payment', null);
insert into public.auction_queue (id, stream_id, host_id, title, status, winner_id, winning_bid, finished_at) values
 ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000a1', 'Charizard', 'running', '00000000-0000-0000-0000-0000000000b1', 12, now() - interval '50 minutes'),
 ('00000000-0000-0000-0000-0000000000c4', '00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000a1', 'Pikachu', 'running', '00000000-0000-0000-0000-0000000000b1', 3, now() - interval '55 minutes');
insert into public.auction_queue (id, stream_id, host_id, title, status, reserved_by, reserved_order_id, reserved_until) values
 ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000a1', 'Blastoise (buy now)', 'running', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000102', now() - interval '1 hour');
alter table public.orders enable trigger user; alter table public.profiles enable trigger user; alter table public.live_streams enable trigger user; alter table public.auction_queue enable trigger user;
-- The real notify_user only sends to members who have notification preferences, as on the shared database.
insert into public.notification_preferences (user_id) select id from auth.users on conflict do nothing;
