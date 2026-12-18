-- Rehearsal seed. Never run against the shared database.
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
alter table public.orders disable trigger user; alter table public.live_streams disable trigger user;
alter table public.profiles disable trigger user; alter table public.direct_messages disable trigger user;
alter table public.receipts disable trigger user; alter table public.audit_logs disable trigger user;
alter table public.stream_payment_events disable trigger user;
alter table public.notifications disable trigger user;
-- The live rule that refuses unknown notice kinds stays on, so a refused kind cannot pass unnoticed.
DO $d$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.notifications'::regclass AND tgfoid = 'public.notifications_validate_insert'::regproc) THEN CREATE TRIGGER trg_notifications_validate BEFORE INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION public.notifications_validate_insert(); ELSE ALTER TABLE public.notifications ENABLE TRIGGER USER; END IF; END $d$;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000b1');
insert into public.profiles (id, username) values ('00000000-0000-0000-0000-0000000000a1', 'sellerone'), ('00000000-0000-0000-0000-0000000000b1', 'buyerone') on conflict (id) do update set username = excluded.username;
create function public.t_show(_id uuid, _item text) returns void language sql as $$
  insert into public.live_streams (id, seller_id, title, status, mode, current_item, current_bid, current_bidder_id, ends_at, round_number)
  values (_id, '00000000-0000-0000-0000-0000000000a1', 'Friday Night Pulls', 'live', 'auction', _item, 7, '00000000-0000-0000-0000-0000000000b1', now() - interval '1 second', 0) $$;
-- A paid order and an unpaid Marketplace order that exist before the change.
insert into public.orders (id, buyer_id, seller_id, title, amount, ship_name, ship_address, ship_city, ship_zip, status, payment_status, paid_at) values
 ('00000000-0000-0000-0000-000000001079', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', 'Paid item', 4.6, 'B', '1 St', 'NYC', '10001', 'pending', 'paid', now()),
 ('00000000-0000-0000-0000-000000002000', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', 'Unpaid Marketplace order', 5, 'B', '1 St', 'NYC', '10001', 'pending', 'awaiting_payment', null);
create function public.t_fp() returns text language sql as $$ select md5(string_agg(o.id::text || ':' || o.status || ':' || o.payment_status || ':' || o.amount::text, ',' order by o.id)) from public.orders o where o.id in ('00000000-0000-0000-0000-000000001079','00000000-0000-0000-0000-000000002000') $$;
create table public.t_keep (k text primary key, v text); grant all on public.t_keep to public;
insert into public.t_keep values ('orders_before', public.t_fp());
