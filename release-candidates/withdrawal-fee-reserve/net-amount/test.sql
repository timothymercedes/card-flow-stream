-- Stand-ins for the live payout steps (their real bodies are not in the structure copy): they record exactly what the
-- new step forwards, so the check is "what amount is accepted and what the live step is then given".
create table public.payout_executions (payout_request_id uuid primary key, seller_id uuid not null, amount_cents integer not null, currency text not null default 'usd', environment text not null default 'live', state text not null default 'sending');
create table public.t_forwarded (n serial, request uuid, amount integer, status text);
create table public.t_alerts (n serial, request uuid, details jsonb);
create function public.withdrawal_apply_provider_state(_id uuid, _payout_id text, _status text, _amount_cents integer, _currency text, _account text, _livemode boolean, _event_id text, _failure text) returns jsonb language plpgsql as $$
begin insert into public.t_forwarded(request, amount, status) values (_id, _amount_cents, _status); return jsonb_build_object('outcome', 'applied', 'state', _status); end $$;
create function public.withdrawal_log(_id uuid, _seller uuid, _event text, _from text, _to text, _details jsonb, _alert boolean) returns void language sql as $$ insert into public.t_alerts(request, details) values (_id, _details) $$;
\ir schema.sql
create function public.ex(_r text) returns void language sql as $$ insert into public.payout_executions(payout_request_id, seller_id, amount_cents) select id, user_id, amount_cents from public.payout_requests where id = public.req(_r) $$;
create function public.rep(_r text, _status text, _cents integer) returns text language sql as $$ select public.svc(format($q$select withdrawal_apply_provider_state_net(%L, 'po_test', %L, %s, 'usd', 'acct_x', true, null, null)->>'outcome'$q$, public.req(_r), _status, _cents)) $$;
create function public.fwd(_r text) returns text language plpgsql volatile as $$ begin return (select coalesce(string_agg(amount || ':' || status, ' ' order by n), 'none') from public.t_forwarded where request = public.req(_r)); end $$;

-- A. No fee attached: exactly today's behaviour.
select mk_req('free', 's1', 10000, now()); select ex('free');
select ck('no fee: the full amount is sent', svc(format($$select withdrawal_send_amount(%L)->>'send_cents'$$, req('free'))), '10000');
select ck('no fee: a report for the full amount goes to the live step unchanged', rep('free', 'paid', 10000) || ' ' || fwd('free'), 'applied 10000:paid');
select ck('no fee: a wrong amount is still judged by the live step itself', rep('free', 'paid', 9900) || ' ' || fwd('free'), 'applied 10000:paid 9900:paid');

-- B. Fee attached (made-up 1% policy on the throwaway database only).
select mk_req('fee', 's1', 10000, now()); select ex('fee');
insert into public.withdrawal_fee_charges (payout_request_id, seller_id, environment, policy_version, method, gross_cents, fee_cents, net_cents)
  values (req('fee'), uid('s1'), 'live', (select version from public.withdrawal_fee_policies order by version limit 1), 'standard', 10000, 100, 9900);
select ck('fee: the deposit amount is sent, never the full amount', svc(format($$select (withdrawal_send_amount(%L)->>'send_cents') || '/' || (withdrawal_send_amount(%L)->>'fee_cents')$$, req('fee'), req('fee'))), '9900/100');
select ck('fee: a bank payout of the full amount is refused and never reaches the live step', rep('fee', 'paid', 10000) || ' ' || fwd('fee'), 'mismatch none');
select ck('fee: the refusal alerts the Owner with both amounts', (select details->>'amount_cents' || '/' || (details->>'expected_cents') from t_alerts where request = req('fee')), '10000/9900');
select ck('fee: a payout one cent off is refused', rep('fee', 'paid', 9901), 'mismatch');
select ck('fee: the deposit amount is accepted and the live step is given the full amount to take from the balance', rep('fee', 'paid', 9900) || ' ' || fwd('fee'), 'applied 10000:paid');
select ck('fee: a later return of the same payout is also matched on the deposit amount', rep('fee', 'failed', 9900) || ' ' || fwd('fee'), 'applied 10000:paid 10000:failed');
update public.withdrawal_fee_charges set state = 'void' where payout_request_id = req('fee');
select ck('fee no longer pending: nothing is sent until reviewed', svc(format($$select withdrawal_send_amount(%L)->>'reason'$$, req('fee'))), 'fee_state:void');

-- C. A fee record that does not belong to the withdrawal.
select mk_req('odd', 's2', 5000, now()); select ex('odd');
insert into public.withdrawal_fee_charges (payout_request_id, seller_id, environment, policy_version, method, gross_cents, fee_cents, net_cents)
  values (req('odd'), uid('s2'), 'live', (select version from public.withdrawal_fee_policies order by version limit 1), 'standard', 6000, 60, 5940);
select ck('a fee record for a different amount sends nothing', svc(format($$select withdrawal_send_amount(%L)->>'reason'$$, req('odd'))), 'fee_record_does_not_match_withdrawal');
select ck('and its payout report is refused', rep('odd', 'paid', 5940) || ' ' || fwd('odd'), 'mismatch none');
select ck('a withdrawal that is not being sent has no amount', svc(format($$select withdrawal_send_amount(%L)->>'reason'$$, gen_random_uuid())), 'not_being_sent');

-- D. Who may run it.
select ck('a seller cannot ask what would be sent', left(run_as('authenticated', uid('s1'), format($$select withdrawal_send_amount(%L)::text$$, req('free'))), 8), 'refused:');
select ck('a seller cannot report a payout', left(run_as('authenticated', uid('s1'), format($$select withdrawal_apply_provider_state_net(%L, 'po_x', 'paid', 1, 'usd', 'a', true, null, null)::text$$, req('free'))), 8), 'refused:');
select ck('the Owner cannot either (server only)', left(own(format($$select withdrawal_send_amount(%L)::text$$, req('free'))), 8), 'refused:');
