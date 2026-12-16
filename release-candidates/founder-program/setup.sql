-- Rehearsal fixtures for the throwaway database only.
create table public.t_results (n serial primary key, name text, ok boolean, got text);
create function public.ck(_name text, _got anyelement, _want anyelement) returns void language sql as $$
  insert into public.t_results(name, ok, got) values (_name, _got is not distinct from _want, coalesce(_got::text, 'null') || case when _got is distinct from _want then '  (wanted ' || coalesce(_want::text, 'null') || ')' else '' end) $$;
-- runs a statement as a given role and records whether it was refused
create function public.refused(_name text, _who text, _sql text) returns void language plpgsql as $$
declare v text := 'allowed';
begin
  begin execute format('set local role %I', _who); execute _sql; exception when others then v := 'refused'; end;
  reset role;
  insert into public.t_results(name, ok, got) values (_name, v = 'refused', v);
end $$;
alter table auth.users add column if not exists email_confirmed_at timestamptz;
create table if not exists public.order_pickup_handoffs (order_id uuid primary key, code text not null default 'x', failed_attempts integer not null default 0, locked_until timestamptz, picked_up_at timestamptz, created_at timestamptz not null default now());
create table public.t_users (name text primary key, id uuid not null);
create function public.mk_user(_name text, _created timestamptz, _verified boolean default true) returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into auth.users (id, email, email_confirmed_at, created_at) values (v, _name || '@example.com', case when _verified then _created end, _created);
  insert into public.profiles (id, username, phone_verified, created_at) values (v, _name, _verified, _created)
    on conflict (id) do update set username = excluded.username, phone_verified = excluded.phone_verified, created_at = excluded.created_at;
  insert into public.t_users values (_name, v);
  return v;
end $$;
create function public.uid(_name text) returns uuid language sql stable as $$ select id from public.t_users where name = _name $$;
create function public.keys(_name text) returns text[] language sql immutable as $$ select array['phone:' || _name, 'email:' || _name] $$;
create function public.fno(_no integer) returns uuid language sql stable as $$ select user_id from public.founders where founder_no = _no $$;
create function public.mk_order(_buyer uuid, _seller uuid, _amount numeric, _commission numeric, _paid timestamptz, _listing uuid default null) returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into public.orders (id, buyer_id, seller_id, listing_id, title, amount, shipping_amount, commission_amount, payment_status, paid_at, ship_name, ship_address, ship_city, ship_zip, created_at)
  values (v, _buyer, _seller, _listing, 'Rehearsal item', _amount, 0, _commission, 'paid', _paid, 'Test Buyer', '1 Test St', 'Testville', '10001', _paid);
  return v;
end $$;
-- one referred member, attributed to a founder at a moment
create function public.mk_ref(_name text, _founder uuid, _at timestamptz) returns uuid language plpgsql as $$
declare v uuid; r jsonb;
begin
  v := public.mk_user(_name, _at - interval '1 hour');
  r := public.founder_attribute(v, (select referral_code from public.founders where user_id = _founder), public.keys(_name), '{}', _at);
  if not (r->>'ok')::boolean then raise exception 'fixture referral % refused: %', _name, r; end if;
  return v;
end $$;
create function public.bal(_founder uuid, _bucket text) returns bigint language sql stable as $$ select public.founder_balance('founder', _founder, _bucket) $$;
create function public.et(_ts text) returns timestamptz language sql stable as $$ select (_ts::timestamp at time zone 'America/New_York') $$;
