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
alter table public.orders disable trigger user; alter table public.profiles disable trigger user;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000a2'), ('00000000-0000-0000-0000-0000000000c1');
insert into public.profiles (id, username) values ('00000000-0000-0000-0000-0000000000a1', 'sellerone'), ('00000000-0000-0000-0000-0000000000a2', 'adminone'), ('00000000-0000-0000-0000-0000000000c1', 'ownerone') on conflict (id) do update set username = excluded.username;
insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000c1', 'owner'), ('00000000-0000-0000-0000-0000000000a2', 'admin');
insert into public.orders (id, buyer_id, seller_id, title, amount, shipping_amount, ship_name, ship_address, ship_city, ship_zip, status, payment_status, paid_at, tracking_number, label_transaction_id, carrier) values
 ('00000000-0000-0000-0000-000000000501', '00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1', 'Shippo label order', 30, 5, 'B', '1 St', 'Buffalo', '14201', 'shipped', 'paid', now(), '9400100000000000000001', 'shippo-tx-1', 'USPS');
create function public.t_fp() returns text language sql as $$ select md5(string_agg(o.id::text || ':' || o.status || ':' || o.payment_status || ':' || coalesce(o.tracking_number,'') || ':' || coalesce(o.label_transaction_id,'') || ':' || coalesce(o.carrier,''), ',' order by o.id)) from public.orders o $$;
create table public.t_keep (k text primary key, v text); grant all on public.t_keep to public;
insert into public.t_keep values ('orders_before', public.t_fp());
