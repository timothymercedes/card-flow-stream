-- Revised schedule rehearsal (throwaway database only).
\ir schema.sql
create function public.q(_cents integer, _method text default 'standard') returns text language sql as $$
  select public.svc(format($f$select (j->>'bps') || ':' || (j->>'fee_cents') || ':' || (j->>'net_cents') || ':' || (j->>'policy_version') from withdrawal_fee_quote('live', %s, %L, now() + interval '2 hours', true) j$f$, _cents, _method)) $$;
select ck('installed: the new version is an unapproved draft with the two standard rates', (select standard_small_bps || ':' || standard_small_below_cents || ':' || standard_bps || ':' || instant_bps || ':' || (approved_at is null) from withdrawal_fee_policies where version = 'wf-draft-2'), '200:10000:100:200:true');
select ck('installed: the earlier draft is unchanged and has one rate', (select standard_bps || ':' || coalesce(standard_small_bps::text, '-') from withdrawal_fee_policies where version = 'wf-draft-1'), '100:-');
select ck('installed: every switch is still off and a withdrawal is still free', (select bool_or(standard_fee_on or instant_available or instant_fee_on)::text from withdrawal_fee_settings) || ' ' || q(9999), 'false 0:0:9999:none');
select ck('a draft cannot be switched on', own($$select owner_set_withdrawal_fee_settings('live', true, false, false, 'wf-draft-2', null, 'attempt with the new draft')->>'reason'$$), 'policy_not_approved');
select ck('the threshold belongs to the version and cannot be edited', run_as('postgres', null, $$update withdrawal_fee_policies set standard_small_below_cents = 5000 where version = 'wf-draft-2' returning 'changed'$$), 'refused: Rates belong to the version. Create a new version to change them.');
select ck('the lower rate cannot be edited either', run_as('postgres', null, $$update withdrawal_fee_policies set standard_small_bps = 100 where version = 'wf-draft-2' returning 'changed'$$), 'refused: Rates belong to the version. Create a new version to change them.');
select ck('half a tier is refused', left(run_as('postgres', null, $$insert into withdrawal_fee_policies (version, standard_bps, standard_small_bps, instant_bps) values ('wf-bad', 100, 200, 200) returning 'added'$$), 8), 'refused:');
-- Made-up approval on the throwaway database only.
select ck('rehearsal approval and switch-on', own($$select owner_approve_withdrawal_fee_policy('wf-draft-2', 'sa-test', 'test-method', now() + interval '1 hour', 'rehearsal approval of draft two')->>'ok'$$) || own($$select owner_set_withdrawal_fee_settings('live', true, true, true, 'wf-draft-2', null, 'rehearsal: both fees on')->>'ok'$$), 'truetrue');
select ck('$99.99 standard: 2%, fee $2.00, deposit $97.99', q(9999), '200:200:9799:wf-draft-2');
select ck('$100.00 standard: 1%, fee $1.00, deposit $99.00', q(10000), '100:100:9900:wf-draft-2');
select ck('$100.01 standard: 1%', q(10001), '100:100:9901:wf-draft-2');
select ck('$3.74 standard: 2%, fee $0.07', q(374), '200:7:367:wf-draft-2');
select ck('rounding: $0.24 costs nothing, $0.25 costs one cent (half a cent rounds up)', q(24) || ' ' || q(25), '200:0:24:wf-draft-2 200:1:24:wf-draft-2');
select ck('$99.75 standard rounds $1.995 up to $2.00', q(9975), '200:200:9775:wf-draft-2');
select ck('instant is 2% on both sides of $100', q(9999, 'instant') || ' ' || q(10000, 'instant'), '200:200:9799:wf-draft-2 200:200:9800:wf-draft-2');
select ck('a request made before the effective date stays free', svc($$select (j->>'fee_cents') || ':' || (j->>'policy_version') from withdrawal_fee_quote('live', 9999, 'standard', now(), false) j$$), '0:none');
select ck('sandbox is untouched', svc($$select j->>'fee_cents' from withdrawal_fee_quote('sandbox', 9999, 'standard', now() + interval '2 hours', false) j$$), '0');
create function public.kept(_r text) returns text language plpgsql volatile as $$ begin return (select rate_bps || ':' || gross_cents || ':' || fee_cents || ':' || net_cents from public.withdrawal_fee_charges where payout_request_id = public.req(_r)); end $$;
-- Confirmation keeps the rate, fee and deposit the seller saw.
select mk_req('t99', 's1', 9999, now() + interval '2 hours'), mk_req('t100', 's2', 10000, now() + interval '2 hours');
select ck('figures at the wrong rate are refused and nothing is kept', svc(format($$select withdrawal_fee_attach(%L, %L, 'live', 'standard', 'wf-draft-2', 100, 9899)->>'reason'$$, req('t99'), uid('s1'))) || '/' || (select count(*) from withdrawal_fee_charges), 'stale_quote/0');
select ck('$99.99 confirmed: rate, fee and deposit are kept', svc(format($$select withdrawal_fee_attach(%L, %L, 'live', 'standard', 'wf-draft-2', 200, 9799)->>'recorded'$$, req('t99'), uid('s1'))) || ' ' || kept('t99'), 'true 200:9999:200:9799');
select ck('$100.00 confirmed: rate, fee and deposit are kept', svc(format($$select withdrawal_fee_attach(%L, %L, 'live', 'standard', 'wf-draft-2', 100, 9900)->>'recorded'$$, req('t100'), uid('s2'))) || ' ' || kept('t100'), 'true 100:10000:100:9900');
select ck('confirming again changes nothing', svc(format($$select withdrawal_fee_attach(%L, %L, 'live', 'standard', 'wf-draft-2', 200, 9799)->>'reason'$$, req('t99'), uid('s1'))) || '/' || (select count(*) from withdrawal_fee_charges), 'already_attached/2');
select ck('a member cannot run the quote or the confirmation', left(run_as('authenticated', uid('s1'), $$select withdrawal_fee_quote('live', 9999, 'standard', now())::text$$), 8) || left(run_as('authenticated', uid('s1'), format($$select withdrawal_fee_attach(%L, %L, 'live', 'standard', 'none', 0, 9999)::text$$, req('t99'), uid('s1'))), 8), 'refused:refused:');
-- Partial returns use the fee that was kept with the request, at its own rate.
select ck('$99.99 paid: $2.00 collected', svc(format($$select withdrawal_fee_settle(%L, 'paid', 'po_t99')->>'cents'$$, req('t99'))), '200');
select ck('half comes back: $1.00 of the fee is returned', svc(format($$select withdrawal_fee_settle(%L, 'partially_reversed', 'po_t99_a', 5000)->>'cents'$$, req('t99'))) || ' ' || st('t99'), '100 partially_refunded:200:100');
select ck('the same report again returns nothing more', svc(format($$select coalesce(withdrawal_fee_settle(%L, 'partially_reversed', 'po_t99_a', 5000)->>'cents', '0')$$, req('t99'))) || ' ' || st('t99'), '0 partially_refunded:200:100');
select ck('the rest comes back: the remaining $1.00 is returned, never more than was taken', svc(format($$select withdrawal_fee_settle(%L, 'returned', 'po_t99_b')->>'cents'$$, req('t99'))) || ' ' || st('t99'), '100 refunded:200:200');
select ck('$100.00 failed before payment: no fee', svc(format($$select withdrawal_fee_settle(%L, 'failed', 'po_t100')->>'fee'$$, req('t100'))) || ' ' || st('t100'), 'unchanged void:0:0');
select ck('reserve lines: only what was taken and returned', fee_lines(), 'fee_collected:200 fee_refunded:-100 fee_refunded:-100');
-- Removal.
\set ON_ERROR_STOP off
begin;
\ir rollback.sql
commit;
\set ON_ERROR_STOP on
select ck('removal is refused while a two-rate version is selected', q(9999), '200:200:9799:wf-draft-2');
select ck('the Owner switches everything off', own($$select owner_set_withdrawal_fee_settings('live', false, false, false, null, null, 'rehearsal: switch off again')->>'ok'$$), 'true');
\ir rollback.sql
select ck('after removal: withdrawals are free and every record is kept', q(9999) || ' ' || (select count(*) from withdrawal_fee_charges) || ' ' || (select count(*) from withdrawal_fee_policies), '0:0:9999:none 2 2');
