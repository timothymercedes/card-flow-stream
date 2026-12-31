-- Revised schedule rehearsal (throwaway database only). No live database or provider is contacted.
\ir schema.sql
create function public.q(_cents integer, _method text default 'standard') returns text language sql as $$
  select public.svc(format($f$select case when (j->>'ok')::boolean then coalesce(j->>'bps', 'flat') || ':' || (j->>'fee_cents') || ':' || (j->>'net_cents') || ':' || (j->>'policy_version') else 'error:' || (j->>'reason') end from withdrawal_fee_quote('live', %s, %L, now() + interval '2 hours', true) j$f$, _cents, _method)) $$;
select ck('installed: current version is an unapproved three-tier draft', (select standard_flat_fee_cents || ':' || standard_flat_below_cents || ':' || standard_small_bps || ':' || standard_small_below_cents || ':' || standard_bps || ':' || instant_bps || ':' || (approved_at is null) from withdrawal_fee_policies where version = 'wf-draft-3'), '100:2000:200:10000:100:200:true');
select ck('installed: superseded drafts remain readable', (select count(*) from withdrawal_fee_policies where version in ('wf-draft-1', 'wf-draft-2', 'wf-draft-3')), '3');
select ck('installed: every switch is off and a $1.00 withdrawal is still free', (select bool_or(standard_fee_on or instant_available or instant_fee_on)::text from withdrawal_fee_settings) || ' ' || q(100), 'false 0:0:100:none');
select ck('a draft cannot be switched on', own($$select owner_set_withdrawal_fee_settings('live', true, false, false, 'wf-draft-3', null, 'attempt with the new draft')->>'reason'$$), 'policy_not_approved');
select ck('the flat threshold belongs to the version and cannot be edited', run_as('postgres', null, $$update withdrawal_fee_policies set standard_flat_below_cents = 5000 where version = 'wf-draft-3' returning 'changed'$$), 'refused: Rates belong to the version. Create a new version to change them.');
select ck('the flat amount cannot be edited either', run_as('postgres', null, $$update withdrawal_fee_policies set standard_flat_fee_cents = 50 where version = 'wf-draft-3' returning 'changed'$$), 'refused: Rates belong to the version. Create a new version to change them.');
select ck('half a flat tier is refused', left(run_as('postgres', null, $$insert into withdrawal_fee_policies (version, standard_bps, standard_flat_fee_cents, instant_bps) values ('wf-bad', 100, 100, 200) returning 'added'$$), 8), 'refused:');
select ck('overlapping tiers are refused', left(run_as('postgres', null, $$insert into withdrawal_fee_policies (version, standard_bps, standard_small_bps, standard_small_below_cents, standard_flat_fee_cents, standard_flat_below_cents, instant_bps) values ('wf-bad-2', 100, 200, 10000, 100, 10000, 200) returning 'added'$$), 8), 'refused:');
-- Made-up approval on the throwaway database only.
select ck('rehearsal approval and switch-on', own($$select owner_approve_withdrawal_fee_policy('wf-draft-3', 'sa-test', 'test-method', now() + interval '1 hour', 'rehearsal approval of draft three')->>'ok'$$) || own($$select owner_set_withdrawal_fee_settings('live', true, true, true, 'wf-draft-3', null, 'rehearsal: both fees on')->>'ok'$$), 'truetrue');
select ck('$19.99 standard: flat $1.00, deposit $18.99', q(1999), 'flat:100:1899:wf-draft-3');
select ck('$20.00 standard: 2%, fee $0.40, deposit $19.60', q(2000), '200:40:1960:wf-draft-3');
select ck('$99.99 standard: 2%, fee $2.00, deposit $97.99', q(9999), '200:200:9799:wf-draft-3');
select ck('$100.00 standard: 1%, fee $1.00, deposit $99.00', q(10000), '100:100:9900:wf-draft-3');
select ck('$100.01 standard: 1%', q(10001), '100:100:9901:wf-draft-3');
select ck('$20.25 rounds 2% of $20.25 up to $0.41', q(2025), '200:41:1984:wf-draft-3');
select ck('$99.75 rounds $1.995 up to $2.00', q(9975), '200:200:9775:wf-draft-3');
select ck('instant is 2% on both sides of $100', q(9999, 'instant') || ' ' || q(10000, 'instant'), '200:200:9799:wf-draft-3 200:200:9800:wf-draft-3');
select ck('gross $1.00 is flagged, never a zero payout', q(100), 'error:owner_exception_required');
select ck('gross below $1.00 is flagged, never a negative payout', q(50), 'error:owner_exception_required');
select ck('a request made before the effective date stays free', svc($$select (j->>'fee_cents') || ':' || (j->>'policy_version') from withdrawal_fee_quote('live', 1999, 'standard', now(), false) j$$), '0:none');
select ck('sandbox is untouched', svc($$select j->>'fee_cents' from withdrawal_fee_quote('sandbox', 1999, 'standard', now() + interval '2 hours', false) j$$), '0');
create function public.kept(_r text) returns text language plpgsql volatile as $$ begin return (select coalesce(rate_bps::text, 'flat') || ':' || gross_cents || ':' || fee_cents || ':' || net_cents from public.withdrawal_fee_charges where payout_request_id = public.req(_r)); end $$;
-- Confirmation keeps the rate, fee and deposit the seller saw.
select mk_req('t19', 's1', 1999, now() + interval '2 hours'), mk_req('t20', 's2', 2000, now() + interval '2 hours'), mk_req('t100', 's3', 10000, now() + interval '2 hours');
select ck('figures at the wrong rate are refused and nothing is kept', svc(format($$select withdrawal_fee_attach(%L, %L, 'live', 'standard', 'wf-draft-3', 40, 1959)->>'reason'$$, req('t19'), uid('s1'))) || '/' || (select count(*) from withdrawal_fee_charges), 'stale_quote/0');
select ck('$19.99 confirmed: flat rate, fee and deposit are kept', svc(format($$select withdrawal_fee_attach(%L, %L, 'live', 'standard', 'wf-draft-3', 100, 1899)->>'recorded'$$, req('t19'), uid('s1'))) || ' ' || kept('t19'), 'true flat:1999:100:1899');
select ck('$20.00 confirmed: percentage rate, fee and deposit are kept', svc(format($$select withdrawal_fee_attach(%L, %L, 'live', 'standard', 'wf-draft-3', 40, 1960)->>'recorded'$$, req('t20'), uid('s2'))) || ' ' || kept('t20'), 'true 200:2000:40:1960');
select ck('$100.00 confirmed: rate, fee and deposit are kept', svc(format($$select withdrawal_fee_attach(%L, %L, 'live', 'standard', 'wf-draft-3', 100, 9900)->>'recorded'$$, req('t100'), uid('s3'))) || ' ' || kept('t100'), 'true 100:10000:100:9900');
select ck('confirming again changes nothing', svc(format($$select withdrawal_fee_attach(%L, %L, 'live', 'standard', 'wf-draft-3', 100, 1899)->>'reason'$$, req('t19'), uid('s1'))) || '/' || (select count(*) from withdrawal_fee_charges), 'already_attached/3');
select ck('a member cannot run the quote or the confirmation', left(run_as('authenticated', uid('s1'), $$select withdrawal_fee_quote('live', 1999, 'standard', now())::text$$), 8) || left(run_as('authenticated', uid('s1'), format($$select withdrawal_fee_attach(%L, %L, 'live', 'standard', 'none', 0, 1999)::text$$, req('t19'), uid('s1'))), 8), 'refused:refused:');
-- Partial returns use the fee that was kept with the request, at its own rate.
select ck('$19.99 paid: $1.00 collected', svc(format($$select withdrawal_fee_settle(%L, 'paid', 'po_t19')->>'cents'$$, req('t19'))), '100');
select ck('half comes back: $0.50 of the flat fee is returned', svc(format($$select withdrawal_fee_settle(%L, 'partially_reversed', 'po_t19_a', 1000)->>'cents'$$, req('t19'))) || ' ' || st('t19'), '50 partially_refunded:100:50');
select ck('the same report again returns nothing more', svc(format($$select coalesce(withdrawal_fee_settle(%L, 'partially_reversed', 'po_t19_a', 1000)->>'cents', '0')$$, req('t19'))) || ' ' || st('t19'), '0 partially_refunded:100:50');
select ck('the rest comes back: the remaining $0.50 is returned, never more than was taken', svc(format($$select withdrawal_fee_settle(%L, 'returned', 'po_t19_b')->>'cents'$$, req('t19'))) || ' ' || st('t19'), '50 refunded:100:100');
select ck('$20.00 failed before payment: no fee', svc(format($$select withdrawal_fee_settle(%L, 'failed', 'po_t20')->>'fee'$$, req('t20'))) || ' ' || st('t20'), 'unchanged void:0:0');
select ck('reserve lines: only what was taken and returned', fee_lines(), 'fee_collected:100 fee_refunded:-50 fee_refunded:-50');
-- Removal.
\set ON_ERROR_STOP off
begin;
\ir rollback.sql
commit;
\set ON_ERROR_STOP on
select ck('removal is refused while a tiered version is selected', q(1999), 'flat:100:1899:wf-draft-3');
select ck('the Owner switches everything off', own($$select owner_set_withdrawal_fee_settings('live', false, false, false, null, null, 'rehearsal: switch off again')->>'ok'$$), 'true');
\ir rollback.sql
select ck('after removal: withdrawals are free and every record is kept', q(1999) || ' ' || (select count(*) from withdrawal_fee_charges) || ' ' || (select count(*) from withdrawal_fee_policies), '0:0:1999:none 3 3');
