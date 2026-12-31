-- 1. Installed and switched off: today's free standard withdrawal is unchanged.
select ck('installed: every switch is off in both environments', (select string_agg(environment || ':' || standard_fee_on || instant_available || instant_fee_on || surplus_transfer_on || coalesce(policy_version, '-'), ' ' order by environment) from withdrawal_fee_settings), 'live:falsefalsefalsefalse- sandbox:falsefalsefalsefalse-');
select ck('installed: the only policy is an unapproved draft at 1% and 2%', (select version || ':' || standard_bps || ':' || instant_bps || ':' || (approved_at is null) from withdrawal_fee_policies), 'wf-draft-1:100:200:true');
select ck('off: $3.74 standard has no fee and deposits $3.74', svc($$select withdrawal_fee_quote('live', 374, 'standard', now())::text$$)::jsonb - 'bps' - 'basis' - 'ok', '{"method":"standard","gross_cents":374,"fee_cents":0,"net_cents":374,"policy_version":"none"}'::jsonb);
select ck('off: instant is not offered', svc($$select withdrawal_fee_quote('live', 374, 'instant', now(), true)->>'reason'$$), 'instant_unavailable');
select mk_req('off1', 's1', 374, now());
select ck('off: confirming a withdrawal records no fee', svc(format($$select withdrawal_fee_attach(%L, %L, 'live', 'standard', 'none', 0, 374)->>'recorded'$$, req('off1'), uid('s1'))) || '/' || (select count(*) from withdrawal_fee_charges), 'false/0');
select ck('off: a paid payout adds nothing to the reserve', svc(format($$select withdrawal_fee_settle(%L, 'paid', 'po_off1')->>'fee'$$, req('off1'))) || '/' || fee_lines(), 'none/none');
select ck('off: the existing request is untouched', (select amount_cents || ':' || status from payout_requests where id = req('off1')), '374:requested');

-- 2. Who may do what.
select ck('a signed-in member cannot read the reserve ledger', left(run_as('authenticated', uid('s1'), 'select count(*)::text from payout_fee_reserve_ledger'), 8), 'refused:');
select ck('a signed-in member cannot read fee settings', left(run_as('authenticated', uid('s1'), 'select count(*)::text from withdrawal_fee_settings'), 8), 'refused:');
select ck('a visitor cannot read fee charges', left(run_as('anon', null, 'select count(*)::text from withdrawal_fee_charges'), 8), 'refused:');
select ck('a member cannot run the fee step', left(run_as('authenticated', uid('s1'), format($$select withdrawal_fee_attach(%L, %L, 'live', 'standard', 'none', 0, 374)::text$$, req('off1'), uid('s1'))), 8), 'refused:');
select ck('a member cannot record a provider cost', left(run_as('authenticated', uid('s1'), $$select payout_reserve_record_cost('live', 'provider_cost_refund', 500, null, 'x')::text$$), 8), 'refused:');
select ck('a member cannot settle a fee', left(run_as('authenticated', uid('s1'), format($$select withdrawal_fee_settle(%L, 'returned', 'x')::text$$, req('off1'))), 8), 'refused:');
select ck('an administrator cannot see the reserve', run_as('authenticated', uid('admin'), $$select owner_payout_reserve_position('live')::text$$), 'refused: Owner only.');
select ck('an administrator cannot change the switches', run_as('authenticated', uid('admin'), $$select owner_set_withdrawal_fee_settings('live', true, false, false, 'wf-draft-1', null, 'trying to switch on')::text$$), 'refused: Owner only.');
select ck('an administrator cannot approve a policy', run_as('authenticated', uid('admin'), $$select owner_approve_withdrawal_fee_policy('wf-draft-1', 'sa-9', 'x', now() + interval '1 day', 'trying to approve it')::text$$), 'refused: Owner only.');
select ck('an administrator cannot add a correction', run_as('authenticated', uid('admin'), format($$select owner_payout_reserve_adjust('live', 100, 'a correction attempt', %L)::text$$, gen_random_uuid())), 'refused: Owner only.');
select ck('the service credential cannot run Owner steps as nobody', svc($$select owner_payout_reserve_position('live')::text$$), 'refused: Owner only.');

-- 3. Switching on needs an approved version; approval is prospective only.
select ck('the Owner cannot switch a fee on with a draft policy', own($$select owner_set_withdrawal_fee_settings('live', true, false, false, 'wf-draft-1', null, 'attempt with a draft policy')->>'reason'$$), 'policy_not_approved');
select ck('approval with a past effective date is refused', own($$select owner_approve_withdrawal_fee_policy('wf-draft-1', 'sa-9', 'verified-method', now() - interval '1 day', 'retroactive attempt here')->>'reason'$$), 'incomplete');
select ck('approval without a Seller Agreement version is refused', own($$select owner_approve_withdrawal_fee_policy('wf-draft-1', '', 'verified-method', now() + interval '1 day', 'no agreement version given')->>'reason'$$), 'incomplete');
select ck('approval without a confirmed collection method is refused', own($$select owner_approve_withdrawal_fee_policy('wf-draft-1', 'sa-9', ' ', now() + interval '1 day', 'no collection method given')->>'reason'$$), 'incomplete');
select ck('nothing changed after the refused attempts', (select (approved_at is null)::text from withdrawal_fee_policies where version = 'wf-draft-1') || '/' || (select count(*) from withdrawal_fee_settings_history), 'true/0');
select ck('the Owner approves with every part present', own($$select owner_approve_withdrawal_fee_policy('wf-draft-1', 'sa-9', 'verified-method', now() + interval '1 hour', 'rehearsal approval of the draft')->>'ok'$$), 'true');
select ck('an approved version cannot be approved again', own($$select owner_approve_withdrawal_fee_policy('wf-draft-1', 'sa-10', 'other', now() + interval '2 hour', 'second approval attempt')->>'reason'$$), 'not_a_draft');
select ck('an approved version cannot be edited, even by the database owner', run_as('postgres', null, $$update withdrawal_fee_policies set standard_bps = 500 where version = 'wf-draft-1' returning 'changed'$$), 'refused: An approved fee policy version cannot be changed. Create a new version.');
select ck('a version cannot be deleted', run_as('postgres', null, $$delete from withdrawal_fee_policies where version = 'wf-draft-1' returning 'deleted'$$), 'refused: A fee policy version is permanent.');
select ck('instant fee without the instant method is refused', own($$select owner_set_withdrawal_fee_settings('live', true, false, true, 'wf-draft-1', null, 'instant fee without method')->>'reason'$$), 'instant_method_off');
select ck('a switch change needs a reason', own($$select owner_set_withdrawal_fee_settings('live', true, false, false, 'wf-draft-1', null, 'short')->>'reason'$$), 'reason_required');
select ck('the Owner switches the standard fee on', own($$select owner_set_withdrawal_fee_settings('live', true, false, false, 'wf-draft-1', null, 'rehearsal: standard fee on')->>'ok'$$), 'true');
select ck('the change is in the permanent history with before and after', (select (before->>'standard_fee_on') || '>' || (after->>'standard_fee_on') || ':' || (actor_id = uid('owner')) from withdrawal_fee_settings_history), 'false>true:true');
select ck('the history cannot be edited', run_as('postgres', null, $$update withdrawal_fee_settings_history set reason = 'x' returning 'changed'$$), 'refused: This record is permanent and cannot be changed or removed.');
select ck('the sandbox switches stayed off', (select standard_fee_on::text from withdrawal_fee_settings where environment = 'sandbox'), 'false');

-- 4. Grandfathering and the calculation. The policy takes effect one hour from now.
select ck('a request made before the effective date pays no fee', svc($$select withdrawal_fee_quote('live', 10000, 'standard', now())->>'fee_cents'$$), '0');
create function public.q(_cents integer, _method text default 'standard', _eligible boolean default true) returns text language sql as $$
  select coalesce(j->>'fee_cents', j->>'reason') || coalesce('/' || (j->>'net_cents'), '') from (select svc(format($f$select withdrawal_fee_quote('live', %s, %L, now() + interval '1 day', %L)::text$f$, _cents, _method, _eligible))::jsonb j) x $$;
select ck('standard 1%: $3.74 -> fee $0.04, deposit $3.70', q(374), '4/370');
select ck('standard 1%: $10 -> fee $0.10, deposit $9.90', q(1000), '10/990');
select ck('standard 1%: $100 -> fee $1.00, deposit $99.00', q(10000), '100/9900');
select ck('standard 1%: $1,000 -> fee $10.00, deposit $990.00', q(100000), '1000/99000');
select ck('rounding: $0.49 -> no fee (0.49 of a cent rounds down)', q(49), '0/49');
select ck('rounding: $0.50 -> fee $0.01 (half a cent rounds up)', q(50), '1/49');
select ck('rounding: $1.49 -> $0.01 and $1.50 -> $0.02', q(149) || ' ' || q(150), '1/148 2/148');
select ck('one cent: no fee, one cent deposited, never zero or negative', q(1), '0/1');
select ck('zero and negative amounts are refused', q(0) || ' ' || q(-5), 'invalid_amount invalid_amount');
select ck('largest amount does not overflow', q(2147483647), '21474836/2126008811');
select ck('instant stays unavailable while its switch is off', q(374, 'instant'), 'instant_unavailable');
select ck('the Owner switches instant and its fee on', own($$select owner_set_withdrawal_fee_settings('live', true, true, true, 'wf-draft-1', null, 'rehearsal: instant on with fee')->>'ok'$$), 'true');
select ck('instant 2%: $3.74 -> fee $0.07, deposit $3.67', q(374, 'instant'), '7/367');
select ck('instant 2%: $10 -> $0.20; $100 -> $2.00; $1,000 -> $20.00', q(1000, 'instant') || ' ' || q(10000, 'instant') || ' ' || q(100000, 'instant'), '20/980 200/9800 2000/98000');
select ck('instant is refused for an account that is not eligible', q(374, 'instant', false), 'instant_not_eligible');
select ck('an unknown method is refused', svc($$select withdrawal_fee_quote('live', 374, 'wire', now())->>'reason'$$), 'invalid_method');
select ck('sandbox still has no fee', svc($$select withdrawal_fee_quote('sandbox', 10000, 'standard', now() + interval '1 day')->>'fee_cents'$$), '0');

-- 5. Confirming: stale figures are refused, one fee per request.
select mk_req('a', 's1', 10000, now() + interval '1 day'), mk_req('old', 's1', 10000, now()), mk_req('b', 's2', 374, now() + interval '1 day'), mk_req('c', 's2', 1000, now() + interval '1 day'),
       mk_req('d', 's3', 10000, now() + interval '1 day'), mk_req('e', 's3', 5000, now() + interval '1 day'), mk_req('f', 's1', 2000, now() + interval '1 day'), mk_req('g', 's1', 3000, now() + interval '1 day');
create function public.attach(_r text, _s text, _method text, _ver text, _fee integer, _net integer) returns jsonb language sql as $$
  select svc(format($f$select withdrawal_fee_attach(%L, %L, 'live', %L, %L, %s, %s, true)::text$f$, req(_r), uid(_s), _method, _ver, _fee, _net))::jsonb $$;
create function public.settle(_r text, _event text, _ref text, _back integer default null) returns jsonb language sql as $$
  select svc(format($f$select withdrawal_fee_settle(%L, %L, %L, %s)::text$f$, req(_r), _event, _ref, coalesce(_back::text, 'null')))::jsonb $$;
select ck('a pending request from before the effective date keeps no fee when confirmed', attach('old', 's1', 'standard', 'none', 0, 10000)->>'recorded', 'false');
select ck('the seller saw no fee but a fee applies: refused as stale', attach('a', 's1', 'standard', 'none', 0, 10000)->>'reason', 'stale_quote');
select ck('the seller saw a different fee: refused as stale', attach('a', 's1', 'standard', 'wf-draft-1', 99, 9901)->>'reason', 'stale_quote');
select ck('nothing was recorded by the refused confirmations', (select count(*) from withdrawal_fee_charges), 0::bigint);
select ck('another seller cannot attach a fee to this request', attach('a', 's2', 'standard', 'wf-draft-1', 100, 9900)->>'reason', 'not_found');
select ck('matching figures are recorded', attach('a', 's1', 'standard', 'wf-draft-1', 100, 9900)->>'recorded', 'true');
select ck('repeating the same confirmation records nothing new', (attach('a', 's1', 'standard', 'wf-draft-1', 100, 9900)->>'reason') || '/' || (select count(*) from withdrawal_fee_charges), 'already_attached/1');
select ck('a second, different fee on the same request is refused', attach('a', 's1', 'instant', 'wf-draft-1', 200, 9800)->>'ok', 'false');
select ck('the withdrawal request itself is unchanged by the fee record', (select amount_cents || ':' || status from payout_requests where id = req('a')), '10000:requested');
select ck('no fee is counted before the payout is paid', fee_lines(), 'none');
update payout_requests set status = 'processing' where id = req('g');
select ck('a request already being sent cannot get a fee added', attach('g', 's1', 'standard', 'wf-draft-1', 30, 2970)->>'reason', 'not_open');

-- 6. Paid, duplicate notices, failure, return, partial reversal.
select ck('paid: the fee is counted once', settle('a', 'paid', 'po_a')->>'fee', 'collected');
select ck('the same paid notice again changes nothing', (settle('a', 'paid', 'po_a')->>'fee') || '/' || (settle('a', 'paid', 'po_a_again')->>'fee') || '/' || fee_lines(), 'unchanged/unchanged/fee_collected:100');
select attach('b', 's2', 'standard', 'wf-draft-1', 4, 370), attach('c', 's2', 'instant', 'wf-draft-1', 20, 980), attach('d', 's3', 'standard', 'wf-draft-1', 100, 9900), attach('e', 's3', 'standard', 'wf-draft-1', 50, 4950), attach('f', 's1', 'standard', 'wf-draft-1', 20, 1980);
select ck('failed before it was paid: no fee, nothing in the reserve', (settle('b', 'failed', 'po_b')->>'cents') || '/' || st('b') || '/' || fee_lines(), '0/void:0:0/fee_collected:100');
select ck('a paid notice after a failure is flagged, not charged', (settle('b', 'paid', 'po_b')->>'reason') || '/' || fee_lines(), 'provider_mismatch/fee_collected:100');
select ck('cancelled and never-sent payouts take no fee', (settle('f', 'canceled', 'po_f')->>'cents') || (settle('f', 'not_sent', 'po_f2')->>'cents') || '/' || st('f'), '00/void:0:0');
select settle('c', 'paid', 'po_c');
select ck('returned after paid: the fee goes back exactly once', (settle('c', 'returned', 'po_c_ret')->>'cents') || '/' || (settle('c', 'returned', 'po_c_ret')->>'cents') || '/' || (settle('c', 'returned', 'po_c_ret_2')->>'cents') || '/' || st('c'), '20/0/0/refunded:20:20');
select settle('d', 'paid', 'po_d');
select ck('a quarter of the payout reversed: a quarter of the fee goes back', (settle('d', 'partially_reversed', 'rev_d1', 2500)->>'cents') || '/' || st('d'), '25/partially_refunded:100:25');
select ck('the same reversal reported again returns nothing more', (settle('d', 'partially_reversed', 'rev_d1', 2500)->>'cents') || (settle('d', 'partially_reversed', 'rev_d1b', 2500)->>'cents'), '00');
select ck('the rest reversed: the remaining fee goes back, never more than was taken', (settle('d', 'partially_reversed', 'rev_d2', 99999)->>'cents') || '/' || (settle('d', 'returned', 'rev_d3')->>'cents') || '/' || st('d'), '75/0/refunded:100:100');
select mk_req('rsame', 's3', 10000, now() + interval '1 day');
select attach('rsame', 's3', 'standard', 'wf-draft-1', 100, 9900);
select settle('rsame', 'paid', 'po_rsame');
select ck('part reversed then fully returned under the SAME provider reference: the whole fee still goes back, once', (settle('rsame', 'partially_reversed', 'po_rsame', 2500)->>'cents') || '/' || (settle('rsame', 'returned', 'po_rsame')->>'cents') || '/' || (settle('rsame', 'returned', 'po_rsame')->>'cents') || '/' || st('rsame'), '25/75/0/refunded:100:100');
select ck('a reversal reported for a payout never paid is flagged', settle('e', 'partially_reversed', 'rev_e', 100)->>'reason', 'provider_mismatch');
select ck('an unknown event and a missing reference are refused', (settle('e', 'reversed_twice', 'x')->>'reason') || '/' || (settle('e', 'paid', ' ')->>'reason'), 'invalid_event/no_provider_reference');
select ck('fee records and the reserve agree', svc($$select payout_reserve_integrity('live')::text$$)::jsonb, '{"balanced":true,"double_collected":0,"fee_without_paid_payout":0}'::jsonb);
select ck('fees: collected $3.20, returned $2.20', (select (j->>'fees_collected_cents') || '/' || (j->>'fees_refunded_cents') || '/' || (j->>'balance_cents') from (select own($$select owner_payout_reserve_position('live')::text$$)::jsonb j) x), '320/220/100');

-- 7. Provider costs: by Stripe's id, once, whether or not the payout succeeded; monthly account charge once per month.
create function public.cost(_kind text, _cents integer, _period text, _ref text, _seller text default null, _r text default null) returns text language sql as $$
  select svc(format($f$select payout_reserve_record_cost('live', %L, %s, %L, %L, %L, %L)->>'added'$f$, _kind, _cents, _period, _ref, uid(_seller), req(_r))) $$;
select ck('Stripe payout charge is recorded for a failed payout too', cost('provider_standard_payout', 26, '2031-01', 'txn_b', 's2', 'b'), 'true');
select ck('the same Stripe id is never recorded twice', cost('provider_standard_payout', 26, '2031-01', 'txn_b', 's2', 'b') || '/' || (select count(*) from payout_fee_reserve_ledger where provider_ref = 'txn_b'), 'false/1');
select ck('a cost without a Stripe id is refused', svc($$select payout_reserve_record_cost('live', 'provider_standard_payout', 26, '2031-01', '')->>'reason'$$), 'no_provider_reference');
select ck('a made-up cost kind is refused', svc($$select payout_reserve_record_cost('live', 'fee_collected', 26, '2031-01', 'x')->>'reason'$$), 'invalid_kind');
create function public.accrue(_cents integer, _period text, _seller text, _r text default null) returns text language sql as $$
  select svc(format($f$select payout_reserve_accrue('live', %s, %L, %L, %L)->>'added'$f$, _cents, _period, uid(_seller), req(_r))) $$;
select ck('expected monthly account charge: once per seller per month', accrue(200, '2031-01', 's1') || accrue(200, '2031-01', 's1') || accrue(200, '2031-01', 's1'), 'truefalsefalse');
select ck('a second seller and a second month each count once', accrue(200, '2031-01', 's2') || accrue(200, '2031-02', 's1') || accrue(200, '2031-02', 's1'), 'truetruefalse');
select ck('expected payout charge: once per payout', accrue(50, '2031-01', 's1', 'a') || accrue(50, '2031-01', 's1', 'a'), 'truefalse');
select ck('commitments are $6.50 and exceed the $0.74 balance: shortfall $5.76', (select (j->>'commitments_cents') || '/' || (j->>'balance_cents') || '/' || (j->>'shortfall_cents') || '/' || coalesce(j->>'surplus_cents', 'no target') from (select own($$select owner_payout_reserve_position('live')::text$$)::jsonb j) x), '650/74/576/no target');
select ck('Stripe bills January ($4.00 for two sellers): recorded once', cost('provider_account_month', 400, '2031-01', 'txn_jan') || cost('provider_account_month', 400, '2031-01', 'txn_jan'), 'truefalse');
select ck('January is no longer a commitment; February and the payout still are', (select (j->>'commitments_cents') || '/' || (j->>'account_month_cents') || '/' || (j->>'balance_cents') from (select own($$select owner_payout_reserve_position('live')::text$$)::jsonb j) x), '250/400/-326');
select ck('the payout charge arrives: its commitment ends', cost('provider_standard_payout', 50, '2031-01', 'txn_a', 's1', 'a') || '/' || (select own($$select owner_payout_reserve_position('live')->>'commitments_cents'$$)), 'true/200');
select ck('a returned Stripe charge is added back', cost('provider_cost_refund', 26, '2031-01', 'txn_b_refund') || '/' || (select own($$select owner_payout_reserve_position('live')->>'cost_refunds_cents'$$)), 'true/26');

-- 8. No way out of the reserve; permanent lines; corrections by the Owner only.
select ck('surplus cannot be classified, even by the Owner', own($$select owner_payout_reserve_classify_surplus('live', 1, 'take one cent out')->>'reason'$$), 'disabled');
select ck('the surplus switch cannot be turned on in the database', left(run_as('postgres', null, $$update withdrawal_fee_settings set surplus_transfer_on = true where environment = 'live' returning 'on'$$), 8), 'refused:');
select ck('nobody can insert a surplus line through the service steps', svc($$select payout_reserve_record_cost('live', 'surplus_classified', 100, null, 'x')->>'reason'$$), 'invalid_kind');
select ck('the service credential cannot write the ledger directly', left(svc($$insert into payout_fee_reserve_ledger (environment, kind, amount_cents, idempotency_key) values ('live', 'surplus_classified', -100, 'direct') returning 'written'$$), 8), 'refused:');
select ck('a ledger line cannot be edited', run_as('postgres', null, $$update payout_fee_reserve_ledger set amount_cents = 1 where id = 1 returning 'changed'$$), 'refused: This record is permanent and cannot be changed or removed.');
select ck('a ledger line cannot be deleted', run_as('postgres', null, $$delete from payout_fee_reserve_ledger where id = 1 returning 'deleted'$$), 'refused: This record is permanent and cannot be changed or removed.');
select ck('the ledger cannot be emptied', left(run_as('postgres', null, $$truncate payout_fee_reserve_ledger$$), 8), 'refused:');
select ck('a fee record cannot be deleted', left(run_as('postgres', null, format($$delete from withdrawal_fee_charges where payout_request_id = %L returning 'deleted'$$, req('a'))), 8), 'refused:');
select ck('a wrong-signed line is refused by the table itself', left(run_as('postgres', null, $$insert into payout_fee_reserve_ledger (environment, kind, amount_cents, payout_request_id, idempotency_key) values ('live', 'fee_collected', -5, gen_random_uuid(), 'neg') returning 'written'$$), 8), 'refused:');
select ck('a provider cost with no Stripe id is refused by the table itself', left(run_as('postgres', null, $$insert into payout_fee_reserve_ledger (environment, kind, amount_cents, idempotency_key) values ('live', 'provider_account_month', -200, 'noref') returning 'written'$$), 8), 'refused:');
select ck('Owner correction needs a real reason', own(format($$select owner_payout_reserve_adjust('live', 300, 'short', %L)->>'reason'$$, gen_random_uuid())), 'invalid');
select ck('Owner correction is recorded once per form', (select own(format($$select owner_payout_reserve_adjust('live', 300, 'rehearsal correction with reason', %L)->>'added'$$, x)) || own(format($$select owner_payout_reserve_adjust('live', 300, 'rehearsal correction with reason', %L)->>'added'$$, x)) from (select gen_random_uuid() x) g), 'truefalse');
select ck('with a target set the surplus is what is left above commitments and target', own($$select owner_set_withdrawal_fee_settings('live', true, true, true, 'wf-draft-1', 50, 'rehearsal: set a reserve target')->>'ok'$$) || '/' || (select own($$select owner_payout_reserve_position('live')->>'surplus_cents'$$)), 'true/0');
select ck('the Owner reads every line, in order', (select own($$select count(*)::text from owner_payout_reserve_lines('live')$$)), (select count(*)::text from payout_fee_reserve_ledger where environment = 'live'));
select ck('date filter: nothing before today, everything from today', own($$select (owner_payout_reserve_position('live', null, now() - interval '1 day')->>'lines') || '/' || (owner_payout_reserve_position('live', now() - interval '1 day', null)->>'lines')$$), '0/' || (select count(*) from payout_fee_reserve_ledger where environment = 'live'));
select ck('the sums of the parts equal the balance', (select ((j->>'fees_collected_cents')::int - (j->>'fees_refunded_cents')::int - (j->>'account_month_cents')::int - (j->>'standard_payout_cents')::int - (j->>'instant_payout_cents')::int + (j->>'cost_refunds_cents')::int + (j->>'adjustments_cents')::int - (j->>'classified_cents')::int) = (j->>'balance_cents')::int and (j->>'balance_cents')::int = (select sum(amount_cents) from payout_fee_reserve_ledger where environment = 'live' and kind not like 'liability%') from (select own($$select owner_payout_reserve_position('live')::text$$)::jsonb j) x), true);
select ck('the sandbox reserve is empty and separate', own($$select (owner_payout_reserve_position('sandbox')->>'lines') || '/' || (owner_payout_reserve_position('sandbox')->>'balance_cents')$$), '0/0');

-- 9. A new policy version makes old figures stale.
insert into withdrawal_fee_policies (version, standard_bps, instant_bps) values ('wf-2', 150, 250);
select own($$select owner_approve_withdrawal_fee_policy('wf-2', 'sa-10', 'verified-method', now() + interval '2 hours', 'rehearsal: second version')::text$$);
select own($$select owner_set_withdrawal_fee_settings('live', true, true, true, 'wf-2', 50, 'rehearsal: move to version two')::text$$);
select ck('figures seen under the old version are refused after the version changes', attach('e', 's3', 'standard', 'wf-draft-1', 50, 4950)->>'reason', 'already_attached');
select mk_req('h', 's3', 10000, now() + interval '1 day');
select ck('a new request quoted under the old version is stale', (attach('h', 's3', 'standard', 'wf-draft-1', 100, 9900)->>'reason') || '/' || (attach('h', 's3', 'standard', 'wf-2', 150, 9850)->>'recorded'), 'stale_quote/true');
select ck('a fee already attached keeps the version it was confirmed under', (select policy_version || ':' || fee_cents from withdrawal_fee_charges where payout_request_id = req('e')), 'wf-draft-1:50');
