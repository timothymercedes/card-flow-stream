-- Revised standard fee schedule (Owner, Dec 31 2026 18:41 UTC). RELEASE CANDIDATE, NOT APPLIED.
-- Standard: $1.00 flat strictly below $20.00; 2% from $20.00 through $99.99; 1% from $100.00. Instant: 2%.
-- Additive columns, new DRAFT policy versions, and three replaced steps of the fee package (guard, quote, attach).
-- Nothing is switched on: every version here is unapproved, so every withdrawal stays free. Gross <= $1.00 is
-- flagged for an Owner exception/minimum decision; it never becomes a zero/negative payout or a whole-balance fee.
alter table public.withdrawal_fee_policies add column standard_small_bps integer check (standard_small_bps between 0 and 9999);
alter table public.withdrawal_fee_policies add column standard_small_below_cents integer check (standard_small_below_cents > 0);
alter table public.withdrawal_fee_policies add constraint withdrawal_fee_policy_small_tier_complete check ((standard_small_bps is null) = (standard_small_below_cents is null));
alter table public.withdrawal_fee_policies add column standard_flat_fee_cents integer check (standard_flat_fee_cents > 0);
alter table public.withdrawal_fee_policies add column standard_flat_below_cents integer check (standard_flat_below_cents > 0);
alter table public.withdrawal_fee_policies add constraint withdrawal_fee_policy_flat_tier_complete check ((standard_flat_fee_cents is null) = (standard_flat_below_cents is null));
alter table public.withdrawal_fee_policies add constraint withdrawal_fee_policy_tier_order check (standard_flat_below_cents is null or standard_small_below_cents is null or standard_flat_below_cents < standard_small_below_cents);
-- The rate the seller was quoted and accepted, kept with the fee (older rows stay null).
alter table public.withdrawal_fee_charges add column rate_bps integer check (rate_bps between 0 and 9999);
alter table public.withdrawal_fee_charges add column fee_kind text not null default 'percent' check (fee_kind in ('percent', 'flat'));
alter table public.withdrawal_fee_charges add column flat_fee_cents integer check (flat_fee_cents is null or flat_fee_cents > 0);

create or replace function public.withdrawal_fee_policy_guard() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then raise exception 'A fee policy version is permanent.' using errcode = 'P0001'; end if;
  if old.approved_at is not null then raise exception 'An approved fee policy version cannot be changed. Create a new version.' using errcode = 'P0001'; end if;
  if new.version <> old.version or new.standard_bps <> old.standard_bps or new.instant_bps <> old.instant_bps or new.standard_small_bps is distinct from old.standard_small_bps or new.standard_small_below_cents is distinct from old.standard_small_below_cents or new.standard_flat_fee_cents is distinct from old.standard_flat_fee_cents or new.standard_flat_below_cents is distinct from old.standard_flat_below_cents or new.basis <> old.basis then
    raise exception 'Rates belong to the version. Create a new version to change them.' using errcode = 'P0001'; end if;
  return new;
end $$;

insert into public.withdrawal_fee_policies (version, standard_bps, standard_small_bps, standard_small_below_cents, instant_bps, note)
values ('wf-draft-2', 100, 200, 10000, 200, 'Superseded draft: standard 2% under $100.00 requested, 1% from $100.00; instant 2%. Not approved.');
insert into public.withdrawal_fee_policies (version, standard_bps, standard_small_bps, standard_small_below_cents, standard_flat_fee_cents, standard_flat_below_cents, instant_bps, note)
values ('wf-draft-3', 100, 200, 10000, 100, 2000, 200, 'Draft: standard $1.00 flat under $20.00, 2% from $20.00 through $99.99, 1% from $100.00; instant 2%. Not approved; cannot be switched on.');

create or replace function public.withdrawal_fee_quote(_environment text, _gross_cents integer, _method text, _requested_at timestamptz, _instant_eligible boolean default false) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s public.withdrawal_fee_settings; p public.withdrawal_fee_policies; v_on boolean := false; v_bps integer := 0; v_fee integer := 0; v_kind text := 'percent'; v_flat_fee integer := null;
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
    if v_on then
      if _method = 'standard' and p.standard_flat_below_cents is not null and _gross_cents < p.standard_flat_below_cents then
        v_kind := 'flat'; v_bps := null; v_flat_fee := p.standard_flat_fee_cents; v_fee := p.standard_flat_fee_cents;
      else
        v_bps := case when _method = 'instant' then p.instant_bps when p.standard_small_below_cents is not null and _gross_cents < p.standard_small_below_cents then p.standard_small_bps else p.standard_bps end;
        v_fee := public.withdrawal_fee_amount(_gross_cents, v_bps);
      end if;
    end if;
  end if;
  if v_on and (v_fee >= _gross_cents or _gross_cents - v_fee <= 0) then
    return jsonb_build_object('ok', false, 'reason', 'owner_exception_required', 'owner_exception_required', true, 'gross_cents', _gross_cents, 'fee_cents', v_fee, 'net_cents', _gross_cents - v_fee);
  end if;
  return jsonb_build_object('ok', true, 'method', _method, 'gross_cents', _gross_cents, 'fee_cents', v_fee, 'net_cents', _gross_cents - v_fee, 'bps', v_bps, 'fee_kind', v_kind, 'flat_fee_cents', v_flat_fee,
    'policy_version', case when v_on then p.version else 'none' end, 'basis', 'gross_requested');
end $$;

create or replace function public.withdrawal_fee_attach(_request uuid, _seller uuid, _environment text, _method text, _seen_version text, _seen_fee_cents integer, _seen_net_cents integer, _instant_eligible boolean default false) returns jsonb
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
  insert into public.withdrawal_fee_charges (payout_request_id, seller_id, environment, policy_version, method, gross_cents, fee_cents, net_cents, rate_bps, fee_kind, flat_fee_cents)
  values (_request, _seller, _environment, q->>'policy_version', _method, r.amount_cents, (q->>'fee_cents')::integer, (q->>'net_cents')::integer, (q->>'bps')::integer, coalesce(q->>'fee_kind', 'percent'), (q->>'flat_fee_cents')::integer);
  return q || jsonb_build_object('recorded', true);
end $$;
