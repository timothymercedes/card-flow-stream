-- Withdrawal fee policy + Seller Payout & Connect Fee Reserve. RELEASE CANDIDATE, NOT APPLIED (Owner approved build only, Dec 31 2026).
-- Additive only: five new tables and their own functions. It replaces no existing function, adds no trigger to any
-- existing table, changes no balance and no existing row. Every switch starts OFF and this version cannot turn the
-- surplus transfer on at all. Browsers (anon, authenticated) can read and write nothing here directly.
-- Fee basis: the GROSS amount requested. Net deposited = gross - fee. Whole cents; half a cent rounds up.

create table public.withdrawal_fee_policies (
  version text primary key check (version ~ '^[a-z0-9][a-z0-9.-]{2,40}$'),
  standard_bps integer not null check (standard_bps between 0 and 9999),
  instant_bps integer not null check (instant_bps between 0 and 9999),
  basis text not null default 'gross_requested' check (basis = 'gross_requested'),
  agreement_version text,
  collection_method text,
  effective_at timestamptz,
  approved_by uuid,
  approved_at timestamptz,
  note text,
  created_at timestamptz not null default now(),
  constraint withdrawal_fee_policy_approval_complete check (approved_at is null or (approved_by is not null and agreement_version is not null and collection_method is not null and effective_at is not null))
);
insert into public.withdrawal_fee_policies (version, standard_bps, instant_bps, note)
values ('wf-draft-1', 100, 200, 'Draft: 1% standard, 2% optional instant. Not approved; cannot be switched on.');

create table public.withdrawal_fee_settings (
  environment text primary key check (environment in ('live', 'sandbox')),
  standard_fee_on boolean not null default false,
  instant_available boolean not null default false,
  instant_fee_on boolean not null default false,
  surplus_transfer_on boolean not null default false check (surplus_transfer_on = false),
  reserve_target_cents integer check (reserve_target_cents is null or reserve_target_cents >= 0),
  policy_version text references public.withdrawal_fee_policies(version),
  updated_by uuid,
  updated_at timestamptz not null default now(),
  constraint withdrawal_fee_instant_needs_method check (not instant_fee_on or instant_available),
  constraint withdrawal_fee_needs_policy check (not (standard_fee_on or instant_fee_on or instant_available) or policy_version is not null)
);
insert into public.withdrawal_fee_settings (environment) values ('live'), ('sandbox');

create table public.withdrawal_fee_settings_history (
  id bigint generated always as identity primary key,
  environment text not null,
  before jsonb not null,
  after jsonb not null,
  reason text not null,
  actor_id uuid,
  created_at timestamptz not null default now()
);

create table public.withdrawal_fee_charges (
  payout_request_id uuid primary key,
  seller_id uuid not null,
  environment text not null check (environment in ('live', 'sandbox')),
  policy_version text not null references public.withdrawal_fee_policies(version),
  method text not null check (method in ('standard', 'instant')),
  gross_cents integer not null check (gross_cents > 0),
  fee_cents integer not null check (fee_cents > 0),
  net_cents integer not null check (net_cents > 0),
  state text not null default 'pending' check (state in ('pending', 'collected', 'void', 'partially_refunded', 'refunded')),
  collected_cents integer not null default 0,
  refunded_cents integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint withdrawal_fee_adds_up check (gross_cents = fee_cents + net_cents),
  constraint withdrawal_fee_never_over check (collected_cents between 0 and fee_cents and refunded_cents between 0 and collected_cents)
);
create index withdrawal_fee_charges_seller on public.withdrawal_fee_charges (seller_id, created_at desc);

create table public.payout_fee_reserve_ledger (
  id bigint generated always as identity primary key,
  environment text not null check (environment in ('live', 'sandbox')),
  kind text not null check (kind in ('fee_collected', 'fee_refunded', 'provider_account_month', 'provider_standard_payout', 'provider_instant_payout', 'provider_cost_refund', 'liability_accrued', 'liability_settled', 'adjustment', 'surplus_classified')),
  amount_cents integer not null check (amount_cents <> 0),
  period text check (period is null or period ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  seller_id uuid,
  payout_request_id uuid,
  provider_ref text,
  idempotency_key text not null unique,
  note text,
  actor_id uuid,
  created_at timestamptz not null default now(),
  constraint payout_fee_reserve_sign check (
    (kind in ('fee_collected', 'provider_cost_refund', 'liability_accrued') and amount_cents > 0)
    or (kind in ('fee_refunded', 'provider_account_month', 'provider_standard_payout', 'provider_instant_payout', 'liability_settled', 'surplus_classified') and amount_cents < 0)
    or kind = 'adjustment'),
  constraint payout_fee_reserve_proof check (
    (kind not like 'provider_%' or provider_ref is not null)
    and (kind not in ('fee_collected', 'fee_refunded') or payout_request_id is not null)
    and (kind <> 'adjustment' or (note is not null and length(btrim(note)) >= 10 and actor_id is not null)))
);
create index payout_fee_reserve_ledger_when on public.payout_fee_reserve_ledger (environment, created_at, id);
-- A seller's expected monthly account charge is accrued once per month, however many withdrawals that month.
create unique index payout_fee_reserve_one_month on public.payout_fee_reserve_ledger (environment, seller_id, period) where kind = 'liability_accrued' and seller_id is not null and payout_request_id is null;
create unique index payout_fee_reserve_one_payout_accrual on public.payout_fee_reserve_ledger (environment, payout_request_id) where kind = 'liability_accrued' and payout_request_id is not null;

alter table public.withdrawal_fee_policies enable row level security;
alter table public.withdrawal_fee_settings enable row level security;
alter table public.withdrawal_fee_settings_history enable row level security;
alter table public.withdrawal_fee_charges enable row level security;
alter table public.payout_fee_reserve_ledger enable row level security;
revoke all on public.withdrawal_fee_policies, public.withdrawal_fee_settings, public.withdrawal_fee_settings_history, public.withdrawal_fee_charges, public.payout_fee_reserve_ledger from public, anon, authenticated;
grant select on public.withdrawal_fee_policies, public.withdrawal_fee_settings, public.withdrawal_fee_settings_history, public.withdrawal_fee_charges, public.payout_fee_reserve_ledger to service_role;

-- Permanent records: nobody, including the service credential, edits or removes a reserve line, a history line or a policy.
create function public.payout_fee_reserve_permanent() returns trigger language plpgsql set search_path = public as $$
begin raise exception 'This record is permanent and cannot be changed or removed.' using errcode = 'P0001'; end $$;
create trigger payout_fee_reserve_ledger_permanent before update or delete on public.payout_fee_reserve_ledger for each row execute function public.payout_fee_reserve_permanent();
create trigger payout_fee_reserve_ledger_no_truncate before truncate on public.payout_fee_reserve_ledger for each statement execute function public.payout_fee_reserve_permanent();
create trigger withdrawal_fee_history_permanent before update or delete on public.withdrawal_fee_settings_history for each row execute function public.payout_fee_reserve_permanent();
create trigger withdrawal_fee_charges_no_delete before delete on public.withdrawal_fee_charges for each row execute function public.payout_fee_reserve_permanent();
create function public.withdrawal_fee_policy_guard() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then raise exception 'A fee policy version is permanent.' using errcode = 'P0001'; end if;
  if old.approved_at is not null then raise exception 'An approved fee policy version cannot be changed. Create a new version.' using errcode = 'P0001'; end if;
  if new.version <> old.version or new.standard_bps <> old.standard_bps or new.instant_bps <> old.instant_bps or new.basis <> old.basis then
    raise exception 'Rates belong to the version. Create a new version to change them.' using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger withdrawal_fee_policy_guard before update or delete on public.withdrawal_fee_policies for each row execute function public.withdrawal_fee_policy_guard();

create function public.withdrawal_fee_is_owner() returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (select 1 from public.user_roles where user_id = auth.uid() and role = 'owner') $$;

-- The policy in force for an environment at a moment, or null. Everything must line up, or there is no fee.
create function public.withdrawal_fee_policy_at(_environment text, _at timestamptz) returns public.withdrawal_fee_policies language sql stable security definer set search_path = public as $$
  select p.* from public.withdrawal_fee_settings s join public.withdrawal_fee_policies p on p.version = s.policy_version
  where s.environment = _environment and p.approved_at is not null and p.agreement_version is not null and p.collection_method is not null and p.effective_at <= _at $$;

create function public.withdrawal_fee_amount(_gross_cents integer, _bps integer) returns integer language sql immutable as $$
  select ((_gross_cents::bigint * _bps + 5000) / 10000)::integer $$;

-- The one calculation. `_requested_at` decides the policy: a request made before the effective date never pays a fee.
create function public.withdrawal_fee_quote(_environment text, _gross_cents integer, _method text, _requested_at timestamptz, _instant_eligible boolean default false) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s public.withdrawal_fee_settings; p public.withdrawal_fee_policies; v_on boolean := false; v_bps integer := 0; v_fee integer := 0;
begin
  if _gross_cents is null or _gross_cents <= 0 then return jsonb_build_object('ok', false, 'reason', 'invalid_amount'); end if;
  if _method not in ('standard', 'instant') then return jsonb_build_object('ok', false, 'reason', 'invalid_method'); end if;
  select * into s from public.withdrawal_fee_settings where environment = _environment;
  if not found then return jsonb_build_object('ok', false, 'reason', 'invalid_environment'); end if;
  p := public.withdrawal_fee_policy_at(_environment, _requested_at);
  if _method = 'instant' then
    if not s.instant_available or p.version is null then return jsonb_build_object('ok', false, 'reason', 'instant_unavailable'); end if;
    if not coalesce(_instant_eligible, false) then return jsonb_build_object('ok', false, 'reason', 'instant_not_eligible'); end if;
  end if;
  if p.version is not null then
    v_on := case _method when 'standard' then s.standard_fee_on else s.instant_fee_on end;
    if v_on then v_bps := case _method when 'standard' then p.standard_bps else p.instant_bps end; end if;
  end if;
  v_fee := public.withdrawal_fee_amount(_gross_cents, v_bps);
  if _gross_cents - v_fee <= 0 then return jsonb_build_object('ok', false, 'reason', 'nothing_left'); end if;
  return jsonb_build_object('ok', true, 'method', _method, 'gross_cents', _gross_cents, 'fee_cents', v_fee, 'net_cents', _gross_cents - v_fee, 'bps', v_bps,
    'policy_version', case when v_on then p.version else 'none' end, 'basis', 'gross_requested');
end $$;

-- Ties a fee to one withdrawal request, once. The seller's confirmed figures must equal the server's, or nothing is recorded.
create function public.withdrawal_fee_attach(_request uuid, _seller uuid, _environment text, _method text, _seen_version text, _seen_fee_cents integer, _seen_net_cents integer, _instant_eligible boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.payout_requests; c public.withdrawal_fee_charges; q jsonb;
begin
  select * into r from public.payout_requests where id = _request for update;
  if not found or r.user_id is distinct from _seller then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  select * into c from public.withdrawal_fee_charges where payout_request_id = _request;
  if found then
    return jsonb_build_object('ok', c.method = _method and c.fee_cents = _seen_fee_cents and c.net_cents = _seen_net_cents, 'reason', 'already_attached', 'fee_cents', c.fee_cents, 'net_cents', c.net_cents, 'policy_version', c.policy_version);
  end if;
  if r.status <> 'requested' then return jsonb_build_object('ok', false, 'reason', 'not_open'); end if;
  q := public.withdrawal_fee_quote(_environment, r.amount_cents, _method, r.requested_at, _instant_eligible);
  if not (q->>'ok')::boolean then return q; end if;
  if q->>'policy_version' is distinct from _seen_version or (q->>'fee_cents')::integer is distinct from _seen_fee_cents or (q->>'net_cents')::integer is distinct from _seen_net_cents then
    return jsonb_build_object('ok', false, 'reason', 'stale_quote', 'current', q);
  end if;
  if (q->>'fee_cents')::integer = 0 then return q || jsonb_build_object('recorded', false); end if;
  insert into public.withdrawal_fee_charges (payout_request_id, seller_id, environment, policy_version, method, gross_cents, fee_cents, net_cents)
  values (_request, _seller, _environment, q->>'policy_version', _method, r.amount_cents, (q->>'fee_cents')::integer, (q->>'net_cents')::integer);
  return q || jsonb_build_object('recorded', true);
end $$;

-- What the provider reported for the payout. A fee is counted only for a payout the provider confirmed as paid, and it
-- is returned exactly once if the payout fails, is cancelled, is never sent or comes back. `_reversed_gross_cents` is the
-- running total that came back for a partial reversal. Repeating the same report changes nothing.
create function public.withdrawal_fee_settle(_request uuid, _event text, _provider_ref text, _reversed_gross_cents integer default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c public.withdrawal_fee_charges; v_out integer; v_back integer; v_owed integer; v_key text; v_id bigint;
begin
  if _event not in ('paid', 'failed', 'canceled', 'not_sent', 'returned', 'partially_reversed') then return jsonb_build_object('ok', false, 'reason', 'invalid_event'); end if;
  if _provider_ref is null or btrim(_provider_ref) = '' then return jsonb_build_object('ok', false, 'reason', 'no_provider_reference'); end if;
  select * into c from public.withdrawal_fee_charges where payout_request_id = _request for update;
  if not found then return jsonb_build_object('ok', true, 'fee', 'none'); end if;
  if _event = 'paid' then
    if c.state = 'collected' or c.state in ('partially_refunded', 'refunded') then return jsonb_build_object('ok', true, 'fee', 'unchanged', 'state', c.state); end if;
    if c.state = 'void' then return jsonb_build_object('ok', false, 'reason', 'provider_mismatch', 'state', c.state); end if;
    insert into public.payout_fee_reserve_ledger (environment, kind, amount_cents, seller_id, payout_request_id, provider_ref, idempotency_key, period)
    values (c.environment, 'fee_collected', c.fee_cents, c.seller_id, _request, _provider_ref, 'fee:' || _request, to_char(now() at time zone 'UTC', 'YYYY-MM'))
    on conflict (idempotency_key) do nothing returning id into v_id;
    update public.withdrawal_fee_charges set state = 'collected', collected_cents = fee_cents, updated_at = now() where payout_request_id = _request;
    return jsonb_build_object('ok', true, 'fee', 'collected', 'cents', c.fee_cents);
  end if;
  v_out := c.collected_cents - c.refunded_cents;
  if _event = 'partially_reversed' then
    if c.state = 'void' or c.state = 'pending' then return jsonb_build_object('ok', false, 'reason', 'provider_mismatch', 'state', c.state); end if;
    v_back := least(greatest(coalesce(_reversed_gross_cents, 0), 0), c.gross_cents);
    v_owed := ((c.fee_cents::bigint * v_back) / c.gross_cents)::integer - c.refunded_cents;
    v_owed := least(v_out, greatest(v_owed, 0));
  else
    v_owed := v_out;
  end if;
  if v_owed > 0 then
    -- Keyed on the running total returned, so a later report with the same provider reference still returns what is owed.
    v_key := 'fee-refund:' || _request || ':' || (c.refunded_cents + v_owed);
    insert into public.payout_fee_reserve_ledger (environment, kind, amount_cents, seller_id, payout_request_id, provider_ref, idempotency_key, period)
    values (c.environment, 'fee_refunded', -v_owed, c.seller_id, _request, _provider_ref, v_key, to_char(now() at time zone 'UTC', 'YYYY-MM'))
    on conflict (idempotency_key) do nothing returning id into v_id;
    if v_id is null then return jsonb_build_object('ok', true, 'fee', 'unchanged', 'state', c.state); end if;
  end if;
  update public.withdrawal_fee_charges
    set refunded_cents = refunded_cents + v_owed,
        state = case
          when _event <> 'partially_reversed' and collected_cents = 0 then 'void'
          when _event <> 'partially_reversed' then 'refunded'
          when refunded_cents + v_owed >= fee_cents then 'refunded'
          when refunded_cents + v_owed > 0 then 'partially_refunded'
          else state end,
        updated_at = now()
  where payout_request_id = _request;
  return jsonb_build_object('ok', true, 'fee', case when v_owed > 0 then 'refunded' else 'unchanged' end, 'cents', v_owed);
end $$;

-- A charge Stripe actually made, by Stripe's own transaction id. Recorded whether or not any payout succeeded.
-- `_amount_cents` is the cost as a positive number. The same Stripe id is never recorded twice.
create function public.payout_reserve_record_cost(_environment text, _kind text, _amount_cents integer, _period text, _provider_ref text, _seller uuid default null, _request uuid default null, _note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id bigint; v_open integer;
begin
  if _kind not in ('provider_account_month', 'provider_standard_payout', 'provider_instant_payout', 'provider_cost_refund') then return jsonb_build_object('ok', false, 'reason', 'invalid_kind'); end if;
  if _amount_cents is null or _amount_cents <= 0 then return jsonb_build_object('ok', false, 'reason', 'invalid_amount'); end if;
  if _provider_ref is null or btrim(_provider_ref) = '' then return jsonb_build_object('ok', false, 'reason', 'no_provider_reference'); end if;
  insert into public.payout_fee_reserve_ledger (environment, kind, amount_cents, period, seller_id, payout_request_id, provider_ref, idempotency_key, note)
  values (_environment, _kind, case when _kind = 'provider_cost_refund' then _amount_cents else -_amount_cents end, _period, _seller, _request, _provider_ref, 'provider:' || _environment || ':' || _provider_ref, _note)
  on conflict (idempotency_key) do nothing returning id into v_id;
  if v_id is null then return jsonb_build_object('ok', true, 'added', false); end if;
  -- The bill has arrived: what was expected for it stops being a commitment (once).
  if _kind = 'provider_account_month' and _period is not null then
    select coalesce(sum(amount_cents), 0) into v_open from public.payout_fee_reserve_ledger
      where environment = _environment and period = _period and kind in ('liability_accrued', 'liability_settled') and payout_request_id is null;
    if v_open > 0 then
      insert into public.payout_fee_reserve_ledger (environment, kind, amount_cents, period, provider_ref, idempotency_key, note)
      values (_environment, 'liability_settled', -v_open, _period, _provider_ref, 'settle-month:' || _environment || ':' || _period || ':' || _provider_ref, 'Billed by Stripe') on conflict (idempotency_key) do nothing;
    end if;
  elsif _kind in ('provider_standard_payout', 'provider_instant_payout') and _request is not null then
    select coalesce(sum(amount_cents), 0) into v_open from public.payout_fee_reserve_ledger
      where environment = _environment and payout_request_id = _request and kind in ('liability_accrued', 'liability_settled');
    if v_open > 0 then
      insert into public.payout_fee_reserve_ledger (environment, kind, amount_cents, period, payout_request_id, provider_ref, idempotency_key, note)
      values (_environment, 'liability_settled', -v_open, _period, _request, _provider_ref, 'settle-payout:' || _request, 'Billed by Stripe') on conflict (idempotency_key) do nothing;
    end if;
  end if;
  return jsonb_build_object('ok', true, 'added', true, 'id', v_id);
end $$;

-- A charge expected from Stripe but not billed yet. The caller supplies the amount from Stripe's confirmed terms; this
-- function holds no rate. One per seller per month for the account charge, one per payout for a payout charge.
create function public.payout_reserve_accrue(_environment text, _amount_cents integer, _period text, _seller uuid, _request uuid default null, _note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  if _amount_cents is null or _amount_cents <= 0 or _seller is null or _period is null then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  insert into public.payout_fee_reserve_ledger (environment, kind, amount_cents, period, seller_id, payout_request_id, idempotency_key, note)
  values (_environment, 'liability_accrued', _amount_cents, _period, _seller, _request,
    case when _request is null then 'accrue-month:' || _environment || ':' || _seller || ':' || _period else 'accrue-payout:' || _request end, _note)
  on conflict do nothing returning id into v_id;
  return jsonb_build_object('ok', true, 'added', v_id is not null);
end $$;

create function public.payout_reserve_position_internal(_environment text, _since timestamptz, _until timestamptz) returns jsonb language sql stable security definer set search_path = public as $$
  with l as (select * from public.payout_fee_reserve_ledger where environment = _environment and (_since is null or created_at >= _since) and (_until is null or created_at < _until)),
  s as (select
    coalesce(sum(amount_cents) filter (where kind = 'fee_collected'), 0) fees_collected,
    coalesce(-sum(amount_cents) filter (where kind = 'fee_refunded'), 0) fees_refunded,
    coalesce(-sum(amount_cents) filter (where kind = 'provider_account_month'), 0) account_month,
    coalesce(-sum(amount_cents) filter (where kind = 'provider_standard_payout'), 0) standard_payout,
    coalesce(-sum(amount_cents) filter (where kind = 'provider_instant_payout'), 0) instant_payout,
    coalesce(sum(amount_cents) filter (where kind = 'provider_cost_refund'), 0) cost_refunds,
    coalesce(sum(amount_cents) filter (where kind = 'adjustment'), 0) adjustments,
    coalesce(-sum(amount_cents) filter (where kind = 'surplus_classified'), 0) classified,
    coalesce(sum(amount_cents) filter (where kind not in ('liability_accrued', 'liability_settled')), 0) balance,
    greatest(coalesce(sum(amount_cents) filter (where kind in ('liability_accrued', 'liability_settled')), 0), 0) commitments,
    count(*) lines from l)
  select jsonb_build_object('fees_collected_cents', fees_collected, 'fees_refunded_cents', fees_refunded, 'account_month_cents', account_month, 'standard_payout_cents', standard_payout,
    'instant_payout_cents', instant_payout, 'cost_refunds_cents', cost_refunds, 'adjustments_cents', adjustments, 'classified_cents', classified, 'balance_cents', balance,
    'commitments_cents', commitments, 'shortfall_cents', greatest(commitments - balance, 0),
    'target_cents', (select reserve_target_cents from public.withdrawal_fee_settings where environment = _environment),
    'surplus_cents', (select case when reserve_target_cents is null then null else greatest(balance - commitments - reserve_target_cents, 0) end from public.withdrawal_fee_settings where environment = _environment),
    'lines', lines) from s $$;

-- Owner only. Reads.
create function public.owner_payout_reserve_position(_environment text, _since timestamptz default null, _until timestamptz default null) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.withdrawal_fee_is_owner() then raise exception 'Owner only.' using errcode = '42501'; end if;
  return public.payout_reserve_position_internal(_environment, _since, _until)
    || jsonb_build_object('settings', (select to_jsonb(s) from public.withdrawal_fee_settings s where environment = _environment),
                          'policies', (select coalesce(jsonb_agg(to_jsonb(p) order by p.created_at), '[]'::jsonb) from public.withdrawal_fee_policies p));
end $$;
create function public.owner_payout_reserve_lines(_environment text, _since timestamptz default null, _until timestamptz default null, _after_id bigint default 0, _limit integer default 500) returns setof public.payout_fee_reserve_ledger language plpgsql stable security definer set search_path = public as $$
begin
  if not public.withdrawal_fee_is_owner() then raise exception 'Owner only.' using errcode = '42501'; end if;
  return query select * from public.payout_fee_reserve_ledger l where l.environment = _environment and (_since is null or l.created_at >= _since) and (_until is null or l.created_at < _until) and l.id > coalesce(_after_id, 0) order by l.id limit least(greatest(coalesce(_limit, 500), 1), 1000);
end $$;

-- Owner only: a correction with a reason. It records a decision; it moves no money.
create function public.owner_payout_reserve_adjust(_environment text, _amount_cents integer, _note text, _request_id uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  if not public.withdrawal_fee_is_owner() then raise exception 'Owner only.' using errcode = '42501'; end if;
  if _amount_cents is null or _amount_cents = 0 or _note is null or length(btrim(_note)) < 10 or _request_id is null then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  insert into public.payout_fee_reserve_ledger (environment, kind, amount_cents, idempotency_key, note, actor_id)
  values (_environment, 'adjustment', _amount_cents, 'adjust:' || _request_id, btrim(_note), auth.uid()) on conflict (idempotency_key) do nothing returning id into v_id;
  return jsonb_build_object('ok', true, 'added', v_id is not null);
end $$;

-- There is no way to take money out of the reserve. Surplus classification stays refused in this version, whoever asks.
create function public.owner_payout_reserve_classify_surplus(_environment text, _amount_cents integer, _note text) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.withdrawal_fee_is_owner() then raise exception 'Owner only.' using errcode = '42501'; end if;
  return jsonb_build_object('ok', false, 'reason', 'disabled');
end $$;

-- Owner only: approve a draft version. The effective date must be in the future, so a fee is never retroactive.
create function public.owner_approve_withdrawal_fee_policy(_version text, _agreement_version text, _collection_method text, _effective_at timestamptz, _reason text) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.withdrawal_fee_is_owner() then raise exception 'Owner only.' using errcode = '42501'; end if;
  if coalesce(btrim(_agreement_version), '') = '' or coalesce(btrim(_collection_method), '') = '' or _effective_at is null or _effective_at <= now() or length(coalesce(btrim(_reason), '')) < 10 then
    return jsonb_build_object('ok', false, 'reason', 'incomplete'); end if;
  update public.withdrawal_fee_policies set agreement_version = btrim(_agreement_version), collection_method = btrim(_collection_method), effective_at = _effective_at, approved_by = auth.uid(), approved_at = now(), note = btrim(_reason)
    where version = _version and approved_at is null;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_a_draft'); end if;
  return jsonb_build_object('ok', true);
end $$;

-- Owner only: the switches. A fee switch needs an approved version; every change is kept in the history with its reason.
create function public.owner_set_withdrawal_fee_settings(_environment text, _standard_fee_on boolean, _instant_available boolean, _instant_fee_on boolean, _policy_version text, _reserve_target_cents integer, _reason text) returns jsonb language plpgsql security definer set search_path = public as $$
declare b public.withdrawal_fee_settings; a public.withdrawal_fee_settings; v_any boolean := coalesce(_standard_fee_on, false) or coalesce(_instant_available, false) or coalesce(_instant_fee_on, false);
begin
  if not public.withdrawal_fee_is_owner() then raise exception 'Owner only.' using errcode = '42501'; end if;
  if length(coalesce(btrim(_reason), '')) < 10 then return jsonb_build_object('ok', false, 'reason', 'reason_required'); end if;
  if coalesce(_instant_fee_on, false) and not coalesce(_instant_available, false) then return jsonb_build_object('ok', false, 'reason', 'instant_method_off'); end if;
  if v_any and not exists (select 1 from public.withdrawal_fee_policies where version = _policy_version and approved_at is not null) then return jsonb_build_object('ok', false, 'reason', 'policy_not_approved'); end if;
  if _reserve_target_cents is not null and _reserve_target_cents < 0 then return jsonb_build_object('ok', false, 'reason', 'invalid_target'); end if;
  select * into b from public.withdrawal_fee_settings where environment = _environment for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'invalid_environment'); end if;
  update public.withdrawal_fee_settings set standard_fee_on = coalesce(_standard_fee_on, false), instant_available = coalesce(_instant_available, false), instant_fee_on = coalesce(_instant_fee_on, false),
    policy_version = _policy_version, reserve_target_cents = _reserve_target_cents, updated_by = auth.uid(), updated_at = now() where environment = _environment returning * into a;
  insert into public.withdrawal_fee_settings_history (environment, before, after, reason, actor_id) values (_environment, to_jsonb(b), to_jsonb(a), btrim(_reason), auth.uid());
  return jsonb_build_object('ok', true);
end $$;

-- Do the fee records and the reserve agree? True only when every collected and returned fee has its one ledger line.
create function public.payout_reserve_integrity(_environment text) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'balanced', (select coalesce(sum(collected_cents), 0) from public.withdrawal_fee_charges where environment = _environment) = (select coalesce(sum(amount_cents), 0) from public.payout_fee_reserve_ledger where environment = _environment and kind = 'fee_collected')
            and (select coalesce(sum(refunded_cents), 0) from public.withdrawal_fee_charges where environment = _environment) = (select coalesce(-sum(amount_cents), 0) from public.payout_fee_reserve_ledger where environment = _environment and kind = 'fee_refunded'),
    'double_collected', (select count(*) from (select payout_request_id from public.payout_fee_reserve_ledger where environment = _environment and kind = 'fee_collected' group by 1 having count(*) > 1) d),
    'fee_without_paid_payout', (select count(*) from public.withdrawal_fee_charges where environment = _environment and state = 'void' and collected_cents > 0)) $$;

-- Only the server (service credential) runs the working steps; the Owner's signed-in session runs the owner_ steps.
do $$ declare f text; begin
  foreach f in array array[
    'withdrawal_fee_policy_at(text, timestamptz)', 'withdrawal_fee_amount(integer, integer)', 'withdrawal_fee_quote(text, integer, text, timestamptz, boolean)',
    'withdrawal_fee_attach(uuid, uuid, text, text, text, integer, integer, boolean)', 'withdrawal_fee_settle(uuid, text, text, integer)',
    'payout_reserve_record_cost(text, text, integer, text, text, uuid, uuid, text)', 'payout_reserve_accrue(text, integer, text, uuid, uuid, text)',
    'payout_reserve_position_internal(text, timestamptz, timestamptz)', 'payout_reserve_integrity(text)', 'payout_fee_reserve_permanent()', 'withdrawal_fee_policy_guard()']
  loop execute format('revoke all on function public.%s from public, anon, authenticated', f); execute format('grant execute on function public.%s to service_role', f); end loop;
  foreach f in array array[
    'withdrawal_fee_is_owner()', 'owner_payout_reserve_position(text, timestamptz, timestamptz)', 'owner_payout_reserve_lines(text, timestamptz, timestamptz, bigint, integer)',
    'owner_payout_reserve_adjust(text, integer, text, uuid)', 'owner_payout_reserve_classify_surplus(text, integer, text)',
    'owner_approve_withdrawal_fee_policy(text, text, text, timestamptz, text)', 'owner_set_withdrawal_fee_settings(text, boolean, boolean, boolean, text, integer, text)']
  loop execute format('revoke all on function public.%s from public, anon', f); execute format('grant execute on function public.%s to authenticated, service_role', f); end loop;
end $$;
