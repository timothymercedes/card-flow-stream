-- Rehearsal fixtures for the throwaway database only.
create table public.t_results (n serial primary key, name text, ok boolean, got text);
create function public.ck(_name text, _got anyelement, _want anyelement) returns void language sql as $$
  insert into public.t_results(name, ok, got) values (_name, _got is not distinct from _want, coalesce(_got::text, 'null') || case when _got is distinct from _want then '  (wanted ' || coalesce(_want::text, 'null') || ')' else '' end) $$;
create function public.run_as(_role text, _uid uuid, _sql text) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims', case when _uid is null then '' else json_build_object('sub', _uid, 'role', _role)::text end, true);
  begin execute format('set local role %I', _role); execute _sql into v; exception when others then v := 'refused: ' || sqlerrm; end;
  reset role; perform set_config('request.jwt.claims', '', true);
  return v;
end $$;
create table public.t_users (name text primary key, id uuid not null);
create function public.mk_user(_name text, _role text default null) returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into auth.users (id, email) values (v, _name || '@example.com');
  insert into public.t_users values (_name, v);
  if _role is not null then insert into public.user_roles (user_id, role) values (v, _role::public.app_role); end if;
  return v;
end $$;
create function public.uid(_name text) returns uuid language sql stable as $$ select id from public.t_users where name = _name $$;
create table public.t_req (name text primary key, id uuid not null);
create function public.mk_req(_name text, _seller text, _cents integer, _at timestamptz) returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into public.payout_requests (id, user_id, amount_cents, status, requested_at) values (v, public.uid(_seller), _cents, 'requested', _at);
  insert into public.t_req values (_name, v); return v;
end $$;
create function public.req(_name text) returns uuid language sql stable as $$ select id from public.t_req where name = _name $$;
create function public.svc(_sql text) returns text language sql as $$ select public.run_as('service_role', null, _sql) $$;
create function public.own(_sql text) returns text language sql as $$ select public.run_as('authenticated', public.uid('owner'), _sql) $$;
-- Volatile on purpose: each reads what the step earlier in the same check just wrote.
create function public.fee_lines(_env text default 'live') returns text language plpgsql volatile as $$
begin return (select coalesce(string_agg(kind || ':' || amount_cents, ' ' order by id), 'none') from public.payout_fee_reserve_ledger where environment = _env); end $$;
create function public.st(_r text) returns text language plpgsql volatile as $$
begin return (select state || ':' || collected_cents || ':' || refunded_cents from public.withdrawal_fee_charges where payout_request_id = public.req(_r)); end $$;
select public.mk_user('owner', 'owner'), public.mk_user('admin', 'admin'), public.mk_user('s1'), public.mk_user('s2'), public.mk_user('s3');
