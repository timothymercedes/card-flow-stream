-- Seller-owed postage: collected from the seller's own earnings (Owner approval Dec 19 2026 13:49 UTC).
-- Covers postage PullBid Live paid for a seller's free shipping, a seller's own shipping promotion, and postage that
-- cost more because of the seller's packaging information. Itemized, permanent, never taken twice.
-- Adds five tables and seven functions. Replaces no live function. Touches no existing order, label or balance:
-- only orders paid after this is installed can be charged, and only earnings released after a charge can pay it.
-- Never charges a card or bank account. Safe to run twice.

create table if not exists public.seller_postage_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default true,
  -- Real postage on the app; the team test copy sets 'test'. Test postage is never collected where this says production.
  environment text not null default 'production' check (environment in ('production', 'test')),
  -- How long a seller may dispute before the amount is final. Earnings are only kept back, not final, until then.
  dispute_hours integer not null default 72 check (dispute_hours between 0 and 720),
  -- Orders paid before this moment are never charged: nothing is collected for the past.
  effective_from timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz not null default now()
);
insert into public.seller_postage_settings (id) values (true) on conflict (id) do nothing;

create table if not exists public.seller_postage_settings_history (
  id bigint generated always as identity primary key,
  enabled boolean not null,
  dispute_hours integer not null,
  changed_by uuid not null,
  reason text not null check (length(btrim(reason)) between 3 and 300),
  changed_at timestamptz not null default now()
);

-- One line per postage purchase a seller owes for.
create table if not exists public.seller_postage_charges (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null,
  order_id uuid not null,
  environment text not null check (environment in ('production', 'test')),
  reason text not null check (reason in ('free_shipping', 'shipping_promotion', 'packaging_information')),
  postage_cents integer not null check (postage_cents > 0),
  buyer_paid_cents integer not null check (buyer_paid_cents >= 0),
  seller_discount_cents integer not null default 0 check (seller_discount_cents >= 0),
  original_cents integer not null check (original_cents > 0),
  amount_cents integer not null check (amount_cents >= 0),
  applied_cents integer not null default 0 check (applied_cents >= 0),
  return_due_cents integer not null default 0 check (return_due_cents >= 0),
  reference text not null check (length(reference) between 1 and 200),
  explanation text not null check (length(explanation) between 3 and 500),
  state text not null default 'open' check (state in ('open', 'disputed', 'cancelled')),
  dispute_until timestamptz not null,
  disputed_at timestamptz,
  dispute_note text,
  decided_at timestamptz,
  decided_by uuid,
  decision_note text,
  created_at timestamptz not null default now(),
  constraint seller_postage_charges_once unique (order_id, reference),
  constraint seller_postage_charges_within check (amount_cents <= original_cents and original_cents <= postage_cents - buyer_paid_cents and applied_cents <= original_cents)
);
create index if not exists seller_postage_charges_seller_idx on public.seller_postage_charges (seller_id, created_at desc);

-- What is kept from which order's earnings for which charge.
create table if not exists public.seller_postage_applications (
  charge_id uuid not null references public.seller_postage_charges (id),
  order_id uuid not null,
  cents integer not null check (cents >= 0),
  primary key (charge_id, order_id)
);
create index if not exists seller_postage_applications_order_idx on public.seller_postage_applications (order_id);

-- Every step, permanently.
create table if not exists public.seller_postage_events (
  id bigint generated always as identity primary key,
  charge_id uuid not null references public.seller_postage_charges (id),
  seller_id uuid not null,
  order_id uuid not null,
  source_order_id uuid,
  kind text not null check (kind in ('charged', 'kept', 'returned', 'return_due', 'disputed', 'decided', 'reduced')),
  amount_cents integer not null,
  reference text not null,
  actor_id uuid,
  note text,
  created_at timestamptz not null default now(),
  constraint seller_postage_events_once unique (charge_id, kind, reference)
);
create index if not exists seller_postage_events_seller_idx on public.seller_postage_events (seller_id, id desc);

create or replace function public.seller_postage_events_permanent() returns trigger language plpgsql set search_path to '' as $$
begin raise exception 'Postage records are permanent.'; end $$;
drop trigger if exists seller_postage_events_permanent on public.seller_postage_events;
create trigger seller_postage_events_permanent before update or delete on public.seller_postage_events for each row execute function public.seller_postage_events_permanent();
drop trigger if exists seller_postage_charges_permanent on public.seller_postage_charges;
create trigger seller_postage_charges_permanent before delete on public.seller_postage_charges for each row execute function public.seller_postage_events_permanent();

alter table public.seller_postage_settings enable row level security;
alter table public.seller_postage_settings_history enable row level security;
alter table public.seller_postage_charges enable row level security;
alter table public.seller_postage_applications enable row level security;
alter table public.seller_postage_events enable row level security;
revoke all on public.seller_postage_settings, public.seller_postage_settings_history, public.seller_postage_charges, public.seller_postage_applications, public.seller_postage_events from public, anon, authenticated, service_role;
grant select on public.seller_postage_settings, public.seller_postage_settings_history, public.seller_postage_charges, public.seller_postage_applications, public.seller_postage_events to service_role;
-- A seller reads only their own lines; the Owner and Admins read all. Nobody writes from a browser.
grant select on public.seller_postage_charges, public.seller_postage_applications, public.seller_postage_events to authenticated;
drop policy if exists "Sellers read their own postage charges" on public.seller_postage_charges;
create policy "Sellers read their own postage charges" on public.seller_postage_charges for select to authenticated
  using (seller_id = (select auth.uid()) or (select public.has_role((select auth.uid()), 'owner'::public.app_role)) or (select public.has_role((select auth.uid()), 'admin'::public.app_role)));
drop policy if exists "Sellers read their own postage steps" on public.seller_postage_events;
create policy "Sellers read their own postage steps" on public.seller_postage_events for select to authenticated
  using (seller_id = (select auth.uid()) or (select public.has_role((select auth.uid()), 'owner'::public.app_role)) or (select public.has_role((select auth.uid()), 'admin'::public.app_role)));
drop policy if exists "Sellers read where their postage was kept" on public.seller_postage_applications;
create policy "Sellers read where their postage was kept" on public.seller_postage_applications for select to authenticated
  using (charge_id in (select c.id from public.seller_postage_charges c where c.seller_id = (select auth.uid())) or (select public.has_role((select auth.uid()), 'owner'::public.app_role)) or (select public.has_role((select auth.uid()), 'admin'::public.app_role)));

create or replace function public.seller_postage_tell(_seller uuid, _body text) returns void language plpgsql security definer set search_path to '' as $$
begin
  perform public.notify_user(_user_id => _seller, _type => 'order', _category => 'marketplace', _body => _body, _link => '/seller/debts');
exception when others then null;   -- a notice problem never blocks a postage record
end $$;

-- Records what a seller owes for one postage purchase. The seller always comes from the order, never from the caller.
create or replace function public.seller_postage_charge(_order_id uuid, _environment text, _reason text, _postage_cents integer, _buyer_paid_cents integer, _seller_discount_cents integer, _amount_cents integer, _reference text, _explanation text)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare s public.seller_postage_settings; o record; _id uuid; _existing uuid;
begin
  select * into s from public.seller_postage_settings;
  if not found or not s.enabled then return jsonb_build_object('recorded', false, 'reason', 'off'); end if;
  if _environment is null or _environment not in ('production', 'test') then raise exception 'Unknown postage environment.'; end if;
  if _reason is null or _reason not in ('free_shipping', 'shipping_promotion', 'packaging_information') then raise exception 'Unknown postage reason.'; end if;
  if coalesce(_reference, '') = '' or length(_reference) > 200 then raise exception 'A postage reference is required.'; end if;
  if _explanation is null or length(btrim(_explanation)) < 3 or length(_explanation) > 500 then raise exception 'An explanation is required.'; end if;
  if coalesce(_postage_cents, 0) <= 0 or coalesce(_buyer_paid_cents, -1) < 0 or coalesce(_seller_discount_cents, -1) < 0 or coalesce(_amount_cents, 0) <= 0 then raise exception 'Postage amounts are not valid.'; end if;
  if _amount_cents > _postage_cents - _buyer_paid_cents then raise exception 'A seller is never charged more than the postage the buyer did not pay.'; end if;
  select id, seller_id, payment_status, paid_at, coalesce(company_retail, false) as company_retail into o from public.orders where id = _order_id;
  if not found then raise exception 'Order not found.'; end if;
  if o.seller_id is null or o.company_retail then return jsonb_build_object('recorded', false, 'reason', 'no_seller'); end if;
  if o.payment_status <> 'paid' or o.paid_at is null then return jsonb_build_object('recorded', false, 'reason', 'not_paid'); end if;
  if o.paid_at < s.effective_from then return jsonb_build_object('recorded', false, 'reason', 'before_start'); end if;
  insert into public.seller_postage_charges (seller_id, order_id, environment, reason, postage_cents, buyer_paid_cents, seller_discount_cents, original_cents, amount_cents, reference, explanation, dispute_until)
  values (o.seller_id, _order_id, _environment, _reason, _postage_cents, _buyer_paid_cents, _seller_discount_cents, _amount_cents, _amount_cents, _reference, btrim(_explanation), now() + make_interval(hours => s.dispute_hours))
  on conflict on constraint seller_postage_charges_once do nothing returning id into _id;
  if _id is null then
    select c.id into _existing from public.seller_postage_charges c where c.order_id = _order_id and c.reference = _reference;
    return jsonb_build_object('recorded', false, 'reason', 'already', 'id', _existing);
  end if;
  insert into public.seller_postage_events (charge_id, seller_id, order_id, kind, amount_cents, reference, note) values (_id, o.seller_id, _order_id, 'charged', _amount_cents, _reference, btrim(_explanation));
  if _environment = s.environment then
    perform public.seller_postage_tell(o.seller_id, '$' || to_char(_amount_cents / 100.0, 'FM999990.00') || ' of postage for one of your orders is yours to pay. It will come out of your earnings, never your card. See Amounts Owed for the details and to dispute it.');
  end if;
  return jsonb_build_object('recorded', true, 'id', _id);
end $$;

-- Gives back what is kept above what is owed: to the orders it was kept from, newest first, never more than was kept.
create or replace function public.seller_postage_give_back(_charge uuid, _key text) returns integer language plpgsql security definer set search_path to '' as $$
declare c public.seller_postage_charges; a record; o record; _left integer; _share integer; _back integer := 0; _stuck integer := 0;
begin
  select * into c from public.seller_postage_charges where id = _charge for update;
  if not found then return 0; end if;
  _left := c.applied_cents - c.amount_cents;
  if _left <= 0 then return 0; end if;
  for a in select ap.order_id, ap.cents from public.seller_postage_applications ap where ap.charge_id = _charge and ap.cents > 0 order by ap.order_id desc loop
    exit when _left <= 0;
    select x.id, coalesce(x.payout_paid_amount_cents, 0) as paid, coalesce(x.refunded_amount, 0) as refunded, x.payment_status into o from public.orders x where x.id = a.order_id for update;
    _share := least(_left, a.cents);
    if not found or o.refunded > 0 or o.payment_status <> 'paid' or o.paid < _share then
      -- That order's earnings no longer exist (refunded) or its record does not hold the amount: a person looks at it.
      _stuck := _stuck + _share; _left := _left - _share;
      update public.seller_postage_applications set cents = cents - _share where charge_id = _charge and order_id = a.order_id;
      continue;
    end if;
    update public.orders set payout_paid_amount_cents = payout_paid_amount_cents - _share, payout_paid_at = null where id = a.order_id;
    insert into public.payout_ledger_events (seller_id, order_id, event, amount_cents, reason, details)
    values (c.seller_id, a.order_id, 'adjustment', _share, 'seller_postage_returned', jsonb_build_object('reference', _key, 'charge_id', _charge, 'direction', 'back_to_available_earnings'));
    update public.seller_postage_applications set cents = cents - _share where charge_id = _charge and order_id = a.order_id;
    insert into public.seller_postage_events (charge_id, seller_id, order_id, source_order_id, kind, amount_cents, reference) values (_charge, c.seller_id, c.order_id, a.order_id, 'returned', _share, _key || ':' || a.order_id::text);
    _left := _left - _share; _back := _back + _share;
  end loop;
  update public.seller_postage_charges set applied_cents = applied_cents - _back - _stuck, return_due_cents = return_due_cents + _stuck where id = _charge;
  if _stuck > 0 then
    insert into public.seller_postage_events (charge_id, seller_id, order_id, kind, amount_cents, reference, note) values (_charge, c.seller_id, c.order_id, 'return_due', _stuck, _key, 'Could not be placed back on an order; needs review.');
    begin
      insert into public.financial_integrity_alerts (severity, kind, order_id, amount_cents, details) values ('warning', 'seller_postage_return_due', c.order_id, _stuck, jsonb_build_object('charge_id', _charge, 'seller_id', c.seller_id));
    exception when others then null; end;
  end if;
  if _back > 0 then
    perform public.seller_postage_tell(c.seller_id, '$' || to_char(_back / 100.0, 'FM999990.00') || ' kept for postage was added back to your available earnings.');
  end if;
  return _back;
end $$;

-- Keeps what a seller owes from that seller's own released earnings. Earnings promised to a withdrawal in progress,
-- refunded orders, orders on hold and orders paid before the charge existed (other than the charged order itself)
-- are never used. Inside the dispute time the amount is only kept back; a disputed amount keeps nothing more.
create or replace function public.seller_postage_collect(_seller uuid, _key text) returns jsonb language plpgsql security definer set search_path to '' as $$
declare s public.seller_postage_settings; c record; o record; _pct integer; _avail bigint; _inflight bigint; _budget bigint; _need bigint; _share bigint; _total bigint := 0;
begin
  if _seller is null or coalesce(_key, '') = '' then raise exception 'A seller and a reference are required.'; end if;
  select * into s from public.seller_postage_settings;
  if not found or not s.enabled then return jsonb_build_object('kept_cents', 0, 'off', true); end if;
  perform pg_advisory_xact_lock(hashtext('payout:' || _seller::text));   -- the same lock a withdrawal request takes
  if not exists (select 1 from public.seller_postage_charges x where x.seller_id = _seller and x.environment = s.environment and x.state = 'open' and x.amount_cents > x.applied_cents) then
    return jsonb_build_object('kept_cents', 0);
  end if;
  select coalesce(v.available_cents, 0) into _avail from public.v_seller_available_balance v where v.seller_id = _seller;
  select coalesce(sum(r.amount_cents), 0) into _inflight from public.payout_requests r where r.user_id = _seller and r.status::text in ('requested', 'processing');
  _budget := greatest(coalesce(_avail, 0) - _inflight, 0);
  _pct := public.seller_release_pct(_seller);
  for c in select * from public.seller_postage_charges x where x.seller_id = _seller and x.environment = s.environment and x.state = 'open' and x.amount_cents > x.applied_cents order by x.created_at, x.id for update loop
    exit when _budget <= 0;
    _need := c.amount_cents - c.applied_cents;
    for o in select x.id, greatest(0, floor(coalesce(x.seller_payout_amount, 0) * _pct) - coalesce(x.payout_paid_amount_cents, 0))::bigint as free
      from public.orders x
      where x.seller_id = _seller and x.payment_status = 'paid' and coalesce(x.refunded_amount, 0) = 0
        and (x.carrier_delivered_at is not null or x.envelope_mailed_at is not null) and x.payout_eligible_at <= now() and x.payout_paid_at is null
        and public.order_payout_block_reason(x.id) is null
        and (x.id = c.order_id or x.paid_at >= c.created_at)
      order by (x.id = c.order_id) desc, x.payout_eligible_at, x.id for update loop
      exit when _need <= 0 or _budget <= 0;
      continue when o.free <= 0;
      _share := least(_need, o.free, _budget);
      update public.orders set payout_paid_amount_cents = coalesce(payout_paid_amount_cents, 0) + _share,
        payout_paid_at = case when coalesce(payout_paid_amount_cents, 0) + _share >= coalesce(seller_payout_amount, 0) * 100 then now() else payout_paid_at end
      where id = o.id;
      insert into public.payout_ledger_events (seller_id, order_id, event, amount_cents, reason, details)
      values (_seller, o.id, 'payout_allocated', _share, 'seller_postage_kept', jsonb_build_object('reference', _key, 'charge_id', c.id, 'release_pct', _pct));
      insert into public.seller_postage_applications (charge_id, order_id, cents) values (c.id, o.id, _share)
      on conflict (charge_id, order_id) do update set cents = public.seller_postage_applications.cents + excluded.cents;
      insert into public.seller_postage_events (charge_id, seller_id, order_id, source_order_id, kind, amount_cents, reference)
      values (c.id, _seller, c.order_id, o.id, 'kept', _share, _key || ':' || o.id::text || ':' || (c.amount_cents - _need)::text);
      _need := _need - _share; _budget := _budget - _share; _total := _total + _share;
    end loop;
    update public.seller_postage_charges set applied_cents = amount_cents - _need where id = c.id;
  end loop;
  if _total > 0 then
    perform public.seller_postage_tell(_seller, '$' || to_char(_total / 100.0, 'FM999990.00') || ' of your earnings was kept for postage you owe. See Amounts Owed for each order.');
  end if;
  return jsonb_build_object('kept_cents', _total);
end $$;

-- The seller's own dispute, inside the dispute time. Nothing more is kept while it is reviewed.
create or replace function public.dispute_seller_postage(_charge uuid, _note text) returns void language plpgsql security definer set search_path to '' as $$
declare c public.seller_postage_charges; _me uuid := auth.uid();
begin
  if _me is null then raise exception 'Sign in to dispute a postage charge.'; end if;
  if _note is null or length(btrim(_note)) < 10 or length(_note) > 1000 then raise exception 'Please explain the dispute in 10 to 1000 characters.'; end if;
  select * into c from public.seller_postage_charges where id = _charge and seller_id = _me for update;
  if not found then raise exception 'Postage charge not found.'; end if;
  if c.state <> 'open' or c.amount_cents = 0 then raise exception 'This postage charge cannot be disputed here.'; end if;
  if now() >= c.dispute_until then raise exception 'The time to dispute this postage charge has ended; contact support.'; end if;
  update public.seller_postage_charges set state = 'disputed', disputed_at = now(), dispute_note = btrim(_note) where id = _charge;
  insert into public.seller_postage_events (charge_id, seller_id, order_id, kind, amount_cents, reference, actor_id, note) values (_charge, c.seller_id, c.order_id, 'disputed', c.amount_cents, 'dispute', _me, btrim(_note));
  begin
    insert into public.financial_integrity_alerts (severity, kind, order_id, amount_cents, details) values ('warning', 'seller_postage_disputed', c.order_id, c.amount_cents, jsonb_build_object('charge_id', _charge, 'seller_id', c.seller_id));
  exception when others then null; end;
end $$;

-- Owner or Admin: the reviewed amount (never more than was charged). Anything kept above it goes back at once.
create or replace function public.decide_seller_postage(_actor uuid, _charge uuid, _amount_cents integer, _note text) returns jsonb language plpgsql security definer set search_path to '' as $$
declare c public.seller_postage_charges; _back integer;
begin
  if _actor is null or not exists (select 1 from public.user_roles r where r.user_id = _actor and r.role::text in ('owner', 'admin')) then raise exception 'Only the Owner or an Admin can decide a postage charge.'; end if;
  if _note is null or length(btrim(_note)) < 3 or length(_note) > 500 then raise exception 'A reason of 3 to 500 characters is required.'; end if;
  select * into c from public.seller_postage_charges where id = _charge for update;
  if not found then raise exception 'Postage charge not found.'; end if;
  if c.seller_id = _actor then raise exception 'You cannot decide your own postage charge.'; end if;
  if c.state = 'cancelled' then raise exception 'This postage charge was already cancelled.'; end if;
  if _amount_cents is null or _amount_cents < 0 or _amount_cents > c.amount_cents then raise exception 'The reviewed amount must be between zero and the amount charged.'; end if;
  update public.seller_postage_charges set amount_cents = _amount_cents, state = case when _amount_cents = 0 then 'cancelled' else 'open' end,
    dispute_until = least(dispute_until, now()), decided_at = now(), decided_by = _actor, decision_note = btrim(_note) where id = _charge;
  insert into public.seller_postage_events (charge_id, seller_id, order_id, kind, amount_cents, reference, actor_id, note)
  values (_charge, c.seller_id, c.order_id, 'decided', _amount_cents, 'decision:' || (select count(*) from public.seller_postage_events e where e.charge_id = _charge and e.kind = 'decided')::text, _actor, btrim(_note));
  _back := public.seller_postage_give_back(_charge, 'decision:' || _charge::text || ':' || _amount_cents::text);
  perform public.seller_postage_tell(c.seller_id, case when _amount_cents = 0 then 'A postage charge on one of your orders was cancelled after review.' else 'A postage charge on one of your orders was reviewed. See Amounts Owed for the result.' end);
  return jsonb_build_object('amount_cents', _amount_cents, 'returned_cents', _back);
end $$;

-- The carrier confirmed a refund of that postage: the seller owes that much less, and anything kept above it goes back.
create or replace function public.seller_postage_refunded(_order_id uuid, _reference text, _refund_cents integer) returns jsonb language plpgsql security definer set search_path to '' as $$
declare c public.seller_postage_charges; _new integer; _back integer;
begin
  select * into c from public.seller_postage_charges where order_id = _order_id and reference = _reference for update;
  if not found then return jsonb_build_object('changed', false); end if;
  if exists (select 1 from public.seller_postage_events e where e.charge_id = c.id and e.kind = 'reduced' and e.reference = 'refund:' || _reference) then return jsonb_build_object('changed', false, 'already', true); end if;
  -- A full refund of the postage (or an unknown amount) clears the charge; a part refund lowers it by that part.
  _new := case when _refund_cents is null or _refund_cents >= c.postage_cents then 0 else greatest(0, c.amount_cents - _refund_cents) end;
  update public.seller_postage_charges set amount_cents = _new, state = case when _new = 0 then 'cancelled' else state end where id = c.id;
  insert into public.seller_postage_events (charge_id, seller_id, order_id, kind, amount_cents, reference, note) values (c.id, c.seller_id, c.order_id, 'reduced', _new, 'refund:' || _reference, 'The carrier refunded this postage.');
  _back := public.seller_postage_give_back(c.id, 'refund:' || _reference);
  return jsonb_build_object('changed', true, 'amount_cents', _new, 'returned_cents', _back);
end $$;

-- Owner only: switch collection on or off and set the dispute time. Amounts already recorded stay recorded.
create or replace function public.set_seller_postage_settings(_actor uuid, _enabled boolean, _dispute_hours integer, _reason text) returns void language plpgsql security definer set search_path to '' as $$
begin
  if _actor is null or not exists (select 1 from public.user_roles r where r.user_id = _actor and r.role::text = 'owner') then raise exception 'Only the Owner can change postage collection.'; end if;
  if _enabled is null or _dispute_hours is null or _dispute_hours < 0 or _dispute_hours > 720 then raise exception 'Say whether collection is on and a dispute time of 0 to 720 hours.'; end if;
  if _reason is null or length(btrim(_reason)) < 3 or length(btrim(_reason)) > 300 then raise exception 'A reason of 3 to 300 characters is required.'; end if;
  update public.seller_postage_settings set enabled = _enabled, dispute_hours = _dispute_hours, updated_by = _actor, updated_at = now();
  insert into public.seller_postage_settings_history (enabled, dispute_hours, changed_by, reason) values (_enabled, _dispute_hours, _actor, btrim(_reason));
end $$;

revoke all on function public.seller_postage_events_permanent(), public.seller_postage_tell(uuid, text),
  public.seller_postage_charge(uuid, text, text, integer, integer, integer, integer, text, text), public.seller_postage_give_back(uuid, text),
  public.seller_postage_collect(uuid, text), public.dispute_seller_postage(uuid, text), public.decide_seller_postage(uuid, uuid, integer, text),
  public.seller_postage_refunded(uuid, text, integer), public.set_seller_postage_settings(uuid, boolean, integer, text) from public, anon, authenticated;
grant execute on function public.seller_postage_charge(uuid, text, text, integer, integer, integer, integer, text, text), public.seller_postage_collect(uuid, text),
  public.decide_seller_postage(uuid, uuid, integer, text), public.seller_postage_refunded(uuid, text, integer), public.set_seller_postage_settings(uuid, boolean, integer, text) to service_role;
grant execute on function public.dispute_seller_postage(uuid, text) to authenticated;
