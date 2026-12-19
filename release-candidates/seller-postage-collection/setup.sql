-- Rehearsal seed. Never run against the shared database.
create table public.t_results (n serial primary key, name text, ok boolean, got text);
grant all on public.t_results to public; grant all on sequence public.t_results_n_seq to public;
create function public.t(_name text, _who text, _sql text, _want text) returns void language plpgsql as $$
declare got text;
begin
  begin
    if _who is null then execute 'set local role service_role';
    elsif _who = 'anon' then execute 'set local role anon'; perform set_config('request.jwt.claims', '{}', true);
    elsif _who = 'postgres' then null;
    else perform set_config('request.jwt.claims', json_build_object('sub', _who, 'role', 'authenticated')::text, true); execute 'set local role authenticated'; end if;
    execute 'with r as (' || _sql || ') select coalesce((select string_agg(x, ''|'') from (select (select e.value #>> ''{}'' from jsonb_each(to_jsonb(r)) e limit 1) as x from r) q), ''NONE'')' into got;
  exception when others then got := 'ERROR: ' || sqlerrm; end;
  reset role; perform set_config('request.jwt.claims', '', true);
  insert into public.t_results(name, ok, got) values (_name, got like _want, got);
end $$;
-- Seeding only: changes an order without firing its rules, the way the payment and carrier steps would have.
create function public.t_seed(_sql text) returns void language plpgsql as $$
begin set local session_replication_role = replica; execute _sql; set local session_replication_role = origin; end $$;
-- Columns and the balance view added to the live database after the structure copy was taken (live definitions, word for word).
alter table public.orders add column if not exists company_retail boolean not null default false;
alter table public.payout_ledger_events drop constraint if exists payout_ledger_events_event_check;
alter table public.payout_ledger_events add constraint payout_ledger_events_event_check check (event = any (array['release_scheduled'::text, 'screening_passed'::text, 'hold_placed'::text, 'hold_released'::text, 'payout_allocated'::text, 'adjustment'::text, 'admin_decision'::text]));
alter table public.financial_integrity_alerts drop constraint if exists financial_integrity_alerts_severity_check;
alter table public.financial_integrity_alerts add constraint financial_integrity_alerts_severity_check check (severity = any (array['info'::text, 'warning'::text, 'critical'::text]));
create or replace function public.seller_release_pct(_seller uuid) returns integer language sql stable security definer set search_path to 'public' as $f$
  SELECT COALESCE((
    SELECT CASE WHEN t.frozen THEN 0
                ELSE LEAST(100, GREATEST(0, COALESCE(t.manual_override_pct, t.instant_release_pct))) END
    FROM public.seller_trust t WHERE t.user_id = _seller), 100)
$f$;
create or replace function public.order_payout_block_reason(_order_id uuid) returns text language sql stable security definer set search_path to 'public' as $f$
  SELECT CASE
    WHEN o.payout_held THEN COALESCE(o.payout_hold_reason, 'payout_hold')
    WHEN o.payment_status <> 'paid' THEN 'payment_' || o.payment_status
    WHEN o.lost_marked_at IS NOT NULL OR o.shipping_status IN ('lost_package','returned','delivery_failed') THEN 'delivery_investigation'
    WHEN o.insurance_status IN ('claim_pending') THEN 'delivery_investigation'
    WHEN EXISTS (SELECT 1 FROM public.disputes d WHERE d.order_id = o.id
                 AND d.closed_at IS NULL AND COALESCE(d.status,'') NOT IN ('closed','dismissed')) THEN 'active_dispute'
    WHEN EXISTS (SELECT 1 FROM public.fraud_flags f WHERE f.resolved_at IS NULL
                 AND f.details->>'order_id' = o.id::text) THEN 'fraud_flag'
    ELSE NULL END
  FROM public.orders o WHERE o.id = _order_id
$f$;
drop view if exists public.v_seller_available_balance;
create view public.v_seller_available_balance as
 SELECT seller_id,
    (COALESCE(sum(GREATEST((0)::numeric, (floor((COALESCE(seller_payout_amount, (0)::numeric) * (seller_release_pct(seller_id))::numeric)) - (COALESCE(payout_paid_amount_cents, 0))::numeric))), (0)::numeric))::bigint AS available_cents,
    count(*) AS eligible_orders
   FROM orders o
  WHERE ((payment_status = 'paid'::text) AND (COALESCE(refunded_amount, (0)::numeric) = (0)::numeric) AND ((carrier_delivered_at IS NOT NULL) OR (envelope_mailed_at IS NOT NULL)) AND (payout_eligible_at IS NOT NULL) AND (payout_eligible_at <= now()) AND (payout_paid_at IS NULL) AND (order_payout_block_reason(id) IS NULL))
  GROUP BY seller_id;

select t_seed($s$
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000a2'), ('00000000-0000-0000-0000-0000000000a3'), ('00000000-0000-0000-0000-0000000000b1'), ('00000000-0000-0000-0000-0000000000c1');
insert into public.profiles (id, username) values ('00000000-0000-0000-0000-0000000000a1', 'sellerone'), ('00000000-0000-0000-0000-0000000000a2', 'adminone'), ('00000000-0000-0000-0000-0000000000a3', 'sellertwo'), ('00000000-0000-0000-0000-0000000000b1', 'buyerone'), ('00000000-0000-0000-0000-0000000000c1', 'ownerone') on conflict (id) do update set username = excluded.username;
insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000c1', 'owner'), ('00000000-0000-0000-0000-0000000000a2', 'admin');
$s$);
-- mk(n, seller, earnings in cents, paid how long ago, delivered?): one paid order with no shipping charge.
create function public.mk(_n integer, _seller uuid, _payout_cents integer, _paid_ago interval, _delivered boolean) returns uuid language plpgsql as $$
declare _id uuid := ('00000000-0000-0000-0000-000000000' || _n::text)::uuid;
begin
  perform public.t_seed(format($q$insert into public.orders (id, buyer_id, seller_id, title, amount, shipping_amount, ship_name, ship_address, ship_city, ship_zip, status, payment_status, paid_at, seller_payout_amount, carrier_delivered_at, payout_eligible_at)
    values (%L, '00000000-0000-0000-0000-0000000000b1', %L, 'Order ' || %L, %s, 0, 'B', '1 St', 'Buffalo', '14201', %L, 'paid', clock_timestamp() - %L::interval, %s, %s, %s)$q$,
    _id, _seller, _n, (_payout_cents / 100.0)::text, case when _delivered then 'delivered' else 'pending' end, _paid_ago, (_payout_cents / 100.0)::text,
    case when _delivered then 'now() - interval ''1 hour''' else 'null' end, case when _delivered then 'now() - interval ''1 minute''' else 'null' end));
  return _id;
end $$;
-- The carrier's delivery and the release time, as the tracking step records them.
create function public.deliver(_n integer) returns void language plpgsql as $$
begin perform public.t_seed(format($q$update public.orders set status = 'delivered', carrier_delivered_at = now() - interval '1 hour', payout_eligible_at = now() - interval '1 minute' where id = %L$q$, ('00000000-0000-0000-0000-000000000' || _n::text)::uuid)); end $$;
create function public.oid(_n integer) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-000000000' || _n::text)::uuid $$;
create function public.paid_on(_n integer) returns text language sql as $$ select coalesce(payout_paid_amount_cents, 0)::text || '/' || (payout_paid_at is not null)::text from public.orders where id = public.oid(_n) $$;
create function public.avail(_seller uuid) returns text language sql as $$ select coalesce((select available_cents from public.v_seller_available_balance where seller_id = _seller), 0)::text $$;
grant execute on all functions in schema public to public;
select mk(501, '00000000-0000-0000-0000-0000000000a1', 1000, '2 days', true);    -- an existing balance from before the start
select mk(601, '00000000-0000-0000-0000-0000000000a3', 2000, '1 hour', true);    -- another seller
select mk(502, '00000000-0000-0000-0000-0000000000a1', 500, '1 hour', false);
select mk(503, '00000000-0000-0000-0000-0000000000a1', 30, '1 hour', false);
select mk(505, '00000000-0000-0000-0000-0000000000a1', 500, '1 hour', false);
select t_seed($s$update public.orders set company_retail = true where id = '00000000-0000-0000-0000-000000000505'$s$);
select mk(506, '00000000-0000-0000-0000-0000000000a1', 500, '1 hour', false);
select t_seed($s$update public.orders set payment_status = 'awaiting_payment', paid_at = null where id = '00000000-0000-0000-0000-000000000506'$s$);
create function public.t_fp() returns text language sql as $$ select md5(string_agg(o.id::text || ':' || o.status || ':' || o.payment_status || ':' || coalesce(o.payout_paid_amount_cents, 0) || ':' || coalesce(o.payout_paid_at::text, '') || ':' || coalesce(o.seller_payout_amount::text, '') || ':' || coalesce(o.refunded_amount::text, ''), ',' order by o.id)) from public.orders o where o.id in (public.oid(501), public.oid(601), public.oid(505), public.oid(506)) $$;
-- Seller notices go through the live notice rule: without these no notice is attempted and a refused kind would pass unnoticed.
do $d$ begin if not exists (select 1 from pg_trigger where tgrelid = 'public.notifications'::regclass and tgfoid = 'public.notifications_validate_insert'::regproc) then
  create trigger trg_notifications_validate before insert on public.notifications for each row execute function public.notifications_validate_insert(); end if; end $d$;
insert into public.notification_preferences (user_id) select id from auth.users on conflict do nothing;
create table public.t_keep (k text primary key, v text); grant all on public.t_keep to public;
insert into public.t_keep values ('untouched_before', public.t_fp());
