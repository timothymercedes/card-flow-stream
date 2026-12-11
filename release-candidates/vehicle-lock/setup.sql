-- Rehearsal helpers and seed. Never run against the shared database.
create table public.t_results (n serial primary key, name text, ok boolean, got text);
grant all on public.t_results to public; grant all on sequence public.t_results_n_seq to public;
-- Runs one statement as a member (uid), as a visitor ('anon') or as the server (null) and records the answer.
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
-- Only this package's guard runs on orders, so the checks show what it alone decides.
alter table public.orders disable trigger user;
insert into auth.users (id) values ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b'), ('00000000-0000-0000-0000-000000000011'), ('00000000-0000-0000-0000-000000000012');
insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-00000000000a', 'owner'), ('00000000-0000-0000-0000-00000000000b', 'admin');
-- Records that exist before the lock: one vehicle listing with one paid order, and one tire listing.
insert into public.listings (id, seller_id, title, description, department, product_details, price, buy_now_price) values
 ('00000000-0000-0000-0000-000000001000', '00000000-0000-0000-0000-000000000011', '2014 Toyota Camry SE', 'Clean title', 'automotive', '{"type":"Vehicles","mileage":"90000","odometer_status":"actual"}', 9000, 9000),
 ('00000000-0000-0000-0000-000000001001', '00000000-0000-0000-0000-000000000011', 'Michelin tires 225/45R17', 'Set of four', 'automotive', '{"type":"Tires & Wheels","brand":"Michelin"}', 400, 400);
insert into public.orders (id, buyer_id, seller_id, title, amount, ship_name, ship_address, ship_city, ship_zip, listing_id, status)
 values ('00000000-0000-0000-0000-000000002000', '00000000-0000-0000-0000-000000000012', '00000000-0000-0000-0000-000000000011', '2014 Toyota Camry SE', 9000, 'B', '1 St', 'City', '10001', '00000000-0000-0000-0000-000000001000', 'pending');
insert into public.live_streams (id, seller_id, title, category) values
 ('00000000-0000-0000-0000-000000003000', '00000000-0000-0000-0000-000000000011', 'Garage night', 'automotive'),
 ('00000000-0000-0000-0000-000000003001', '00000000-0000-0000-0000-000000000013', 'Card night', 'pokemon');
