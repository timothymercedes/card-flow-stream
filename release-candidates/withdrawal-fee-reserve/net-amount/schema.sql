-- withdrawal net amount (provider-neutral) -- NOT APPLIED. Apply only once the Owner has approved the fee, its seller
-- agreement and a collection method Stripe has confirmed. Adds two service-only functions and replaces nothing:
-- the live payout steps (withdrawal_begin, withdrawal_apply_provider_state, complete_payout) keep their exact bodies.
-- A withdrawal with no fee attached (every withdrawal today) passes through unchanged.

-- What the sender must send to the bank: the full amount, or the deposit amount when a fee is attached and still pending.
create function public.withdrawal_send_amount(_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare e public.payout_executions; c public.withdrawal_fee_charges;
begin
  select * into e from public.payout_executions where payout_request_id = _id;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_being_sent'); end if;
  select * into c from public.withdrawal_fee_charges where payout_request_id = _id;
  if not found then
    return jsonb_build_object('ok', true, 'gross_cents', e.amount_cents, 'fee_cents', 0, 'send_cents', e.amount_cents, 'policy_version', 'none', 'method', 'standard');
  end if;
  if c.gross_cents <> e.amount_cents or c.seller_id <> e.seller_id or c.environment <> e.environment then
    return jsonb_build_object('ok', false, 'reason', 'fee_record_does_not_match_withdrawal');
  end if;
  if c.state <> 'pending' then return jsonb_build_object('ok', false, 'reason', 'fee_state:' || c.state); end if;
  return jsonb_build_object('ok', true, 'gross_cents', c.gross_cents, 'fee_cents', c.fee_cents, 'send_cents', c.net_cents, 'policy_version', c.policy_version, 'method', c.method);
end $$;

-- The provider's report for a withdrawal. With a fee attached the bank payout must be exactly the deposit amount; the
-- live step then runs with the full amount, so the seller's balance is reduced by what they asked to withdraw.
create function public.withdrawal_apply_provider_state_net(_id uuid, _payout_id text, _status text, _amount_cents integer, _currency text,
  _account text, _livemode boolean, _event_id text, _failure text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e public.payout_executions; c public.withdrawal_fee_charges;
begin
  select * into c from public.withdrawal_fee_charges where payout_request_id = _id;
  if not found then
    return public.withdrawal_apply_provider_state(_id, _payout_id, _status, _amount_cents, _currency, _account, _livemode, _event_id, _failure);
  end if;
  select * into e from public.payout_executions where payout_request_id = _id;
  if not found then raise exception 'This withdrawal is not being sent'; end if;
  if c.gross_cents <> e.amount_cents or c.seller_id <> e.seller_id or c.environment <> e.environment or _amount_cents is distinct from c.net_cents then
    perform public.withdrawal_log(_id, e.seller_id, 'mismatch', e.state, e.state,
      jsonb_build_object('payout', right(_payout_id, 6), 'status', _status, 'amount_cents', _amount_cents, 'expected_cents', c.net_cents, 'fee_cents', c.fee_cents), true);
    return jsonb_build_object('outcome', 'mismatch', 'state', e.state);
  end if;
  return public.withdrawal_apply_provider_state(_id, _payout_id, _status, e.amount_cents, _currency, _account, _livemode, _event_id, _failure);
end $$;

revoke all on function public.withdrawal_send_amount(uuid) from public, anon, authenticated;
revoke all on function public.withdrawal_apply_provider_state_net(uuid, text, text, integer, text, text, boolean, text, text) from public, anon, authenticated;
grant execute on function public.withdrawal_send_amount(uuid) to service_role;
grant execute on function public.withdrawal_apply_provider_state_net(uuid, text, text, integer, text, text, boolean, text, text) to service_role;
