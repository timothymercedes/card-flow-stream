-- Run as ONE transaction (the migration tool does), so a refusal changes nothing.
-- Puts the three steps back exactly as the fee package installed them. Keeps the added columns, the draft version and
-- every record. Refuses while a tiered version is selected, because the earlier step would charge it a single rate.
do $$ begin
  if exists (select 1 from public.withdrawal_fee_settings s join public.withdrawal_fee_policies p on p.version = s.policy_version where p.standard_small_below_cents is not null or p.standard_flat_below_cents is not null) then
    raise exception 'A tiered fee version is selected. Switch the fee off first.' using errcode = 'P0001'; end if;
end $$;
create or replace function public.withdrawal_fee_policy_guard() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then raise exception 'A fee policy version is permanent.' using errcode = 'P0001'; end if;
  if old.approved_at is not null then raise exception 'An approved fee policy version cannot be changed. Create a new version.' using errcode = 'P0001'; end if;
  if new.version <> old.version or new.standard_bps <> old.standard_bps or new.instant_bps <> old.instant_bps or new.basis <> old.basis then
    raise exception 'Rates belong to the version. Create a new version to change them.' using errcode = 'P0001'; end if;
  return new;
end $$;

create or replace function public.withdrawal_fee_quote(_environment text, _gross_cents integer, _method text, _requested_at timestamptz, _instant_eligible boolean default false) returns jsonb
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
  insert into public.withdrawal_fee_charges (payout_request_id, seller_id, environment, policy_version, method, gross_cents, fee_cents, net_cents)
  values (_request, _seller, _environment, q->>'policy_version', _method, r.amount_cents, (q->>'fee_cents')::integer, (q->>'net_cents')::integer);
  return q || jsonb_build_object('recorded', true);
end $$;
