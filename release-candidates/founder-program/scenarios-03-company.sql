-- Part 3: the company-owned PullBid Founder Account, the ledger, agreement changes, inactivity warnings, recognition.
update orders set delivered_at = et('2030-10-23 10:00') where id in (o('i5b'), o('i5c'), o('c2'), o('c3'));
select founder_release_due(et('2030-11-23 10:00'));
select ck('company savings: $1.65 reconciled, $1.48 still provisional, $3.13 contributed in total', (founder_company_position()->>'reconciled_cents') || '/' || (founder_company_position()->>'provisional_cents') || '/' || (founder_company_position()->>'lifetime_gross_cents'), '165/148/313');
select ck('each contribution names its original founder, order, side and reason', (select string_agg((select founder_no from founders where user_id = source_founder_id) || ':' || reason || ':' || sum, ' ' order by (select founder_no from founders where user_id = source_founder_id)) from (select source_founder_id, reason, sum(gross_cents) from founder_company_sources group by 1, 2) x), '5:founder_ineligible:75 6:over_cap:90 105:referral_expired:74 106:referral_expired:37 107:referral_expired:37');
select ck('money owed to founders is counted apart from company savings', (founder_company_position()->>'founder_liabilities_cents')::bigint > 0 and (founder_company_position()->>'provider_funded_cents') = '0', true);
select ck('with no provider-confirmed funding, everything shows as unfunded (ledger only)', (founder_company_position()->>'unfunded_cents')::bigint = (founder_company_position()->>'reconciled_cents')::bigint + (founder_company_position()->>'founder_liabilities_cents')::bigint, true);
select refused('an administrator cannot transfer company savings', 'postgres', format($$select public.founder_company_transfer(%L, 10, 'rehearsal transfer', 't-admin', true)$$, uid('admin')));
select ck('a transfer needs a reason', founder_company_transfer(uid('owner'), 10, 'x', 't-0', true)->>'reason', 'reason_required');
select ck('more than the reconciled free amount is refused (provisional money cannot move)', founder_company_transfer(uid('owner'), 166, 'rehearsal transfer', 't-1', true)->>'reason', 'exceeds_free_funds');
select founder_set_settings(uid('owner'), '{"emergency_floor_cents":100}', 'rehearsal: emergency floor');
select ck('the emergency floor is kept back', (founder_company_position()->>'free_cents') || '/' || (founder_company_transfer(uid('owner'), 66, 'rehearsal transfer', 't-2', true)->>'reason'), '65/exceeds_free_funds');
select ck('a simulated transfer plans the move oldest first, by source', (select string_agg((s->>'cents') || ':' || (select founder_no from founders where user_id = (s->>'source_founder_id')::uuid) || ':' || (s->>'reason'), ' ' order by ord) from jsonb_array_elements(founder_company_transfer(uid('owner'), 65, 'rehearsal transfer', 't-3', true)->'sources') with ordinality x(s, ord)), '50:5:founder_ineligible 15:5:founder_ineligible');
select ck('a simulation moves nothing', (founder_company_position()->>'reconciled_cents') || '/' || (founder_company_position()->>'transferred_cents') || '/' || (select status from founder_company_transfers where idem_key = 't-3'), '165/0/simulated');
select ck('repeating the same request does not plan it twice', (founder_company_transfer(uid('owner'), 65, 'rehearsal transfer', 't-3', true)->>'repeat') || '/' || (select count(*) from founder_company_transfers), 'true/1');
select ck('a real transfer is refused while payouts are off', founder_company_transfer(uid('owner'), 65, 'rehearsal transfer', 't-4', false, 'PROVIDER-1')->>'reason', 'transfers_off');
select founder_set_settings(uid('owner'), '{"payouts_enabled":true}', 'rehearsal only: provider checks');
select ck('a real transfer needs a provider confirmation', founder_company_transfer(uid('owner'), 65, 'rehearsal transfer', 't-5', false, null)->>'reason', 'provider_confirmation_required');
select ck('with no confirmed funding it is refused: founder liabilities must stay covered', founder_company_transfer(uid('owner'), 65, 'rehearsal transfer', 't-6', false, 'PROVIDER-1')->>'reason', 'would_touch_founder_liabilities');
insert into founder_company_funding (amount_cents, provider_ref, confirmed_at, actor_id) values ((founder_company_position()->>'founder_liabilities_cents')::bigint + 100 + 64, 'FUND-REHEARSAL-1', now(), uid('owner'));
select ck('one cent short of covering liabilities and the floor is still refused', founder_company_transfer(uid('owner'), 65, 'rehearsal transfer', 't-7', false, 'PROVIDER-1')->>'reason', 'would_touch_founder_liabilities');
insert into founder_company_funding (amount_cents, provider_ref, confirmed_at, actor_id) values (1, 'FUND-REHEARSAL-2', now(), uid('owner'));
select ck('fully covered and confirmed: the transfer is recorded', founder_company_transfer(uid('owner'), 65, 'rehearsal transfer', 't-8', false, 'PROVIDER-1')->>'status', 'confirmed');
select ck('each cent is tied to its source in the ledger with the provider reference', (select string_agg(amount_cents || ':' || (select k from t_o where id = order_id) || ':' || provider_ref, ' ' order by seq) from founder_ledger where kind = 'owner_transfer'), '50:i5b:PROVIDER-1 15:i5c:PROVIDER-1');
select ck('lifetime contributions never reset on a transfer; what remains held is shown separately', (founder_company_position()->>'lifetime_gross_cents') || '/' || (founder_company_position()->>'reconciled_cents') || '/' || (founder_company_position()->>'transferred_cents') || '/' || csrc(fno(5), null), '313/100/65/75');
select ck('the same confirmed transfer cannot run twice', (founder_company_transfer(uid('owner'), 65, 'rehearsal transfer', 't-8', false, 'PROVIDER-1')->>'repeat') || '/' || (founder_company_position()->>'transferred_cents'), 'true/65');
select ck('nothing more is free above the floor', founder_company_transfer(uid('owner'), 1, 'rehearsal transfer', 't-9', false, 'PROVIDER-2')->>'reason', 'exceeds_free_funds');
update orders set payment_status = 'refunded', refunded_amount = 100 where id = o('i5b');
select ck('a refund on a sale whose savings were already transferred shows as a deficit, not a silent edit', (founder_company_position()->>'deficit_cents') || '/' || (founder_company_position()->>'lifetime_gross_cents') || '/' || (founder_company_position()->>'lifetime_net_cents'), '50/313/263');
select founder_set_settings(uid('owner'), '{"emergency_floor_cents":0}', 'rehearsal: floor to zero');
select ck('no transfer is possible until the deficit is resolved', founder_company_transfer(uid('owner'), 10, 'rehearsal transfer', 't-10', false, 'PROVIDER-3')->>'reason', 'deficit_must_be_resolved');
select founder_set_settings(uid('owner'), '{"payouts_enabled":false}', 'rehearsal: payouts back off');
select refused('a transfer record cannot be edited, even by the Owner', 'postgres', 'update public.founder_company_transfers set amount_cents = 1');
select refused('a funding confirmation cannot be edited', 'postgres', 'update public.founder_company_funding set amount_cents = 1');
select ck('transfers are in the audit trail: one simulated, one confirmed', (select string_agg(action || ':' || count, ' ' order by action) from (select action, count(*) from founder_audit where action like 'company_transfer%' group by 1) x), 'company_transfer:1 company_transfer_simulated:1');

-- ===== ledger: add-only and tamper-evident =====
select refused('a ledger line cannot be edited', 'postgres', 'update public.founder_ledger set amount_cents = amount_cents + 1 where seq = 3');
select refused('a ledger line cannot be deleted', 'postgres', 'delete from public.founder_ledger where seq = 3');
select refused('the ledger cannot be emptied', 'postgres', 'truncate public.founder_ledger');
select refused('a status event cannot be edited', 'postgres', $$update public.founder_status_events set reason = 'x'$$);
select refused('the audit trail cannot be edited', 'postgres', $$update public.founder_audit set action = 'x'$$);
select ck('the ledger chain verifies', founder_ledger_verify()->>'ok', 'true');
select ck('ledger, sale records and balances agree to the cent', founder_integrity()->>'balanced', 'true');
alter table founder_ledger disable trigger founder_ledger_append_only; update founder_ledger set amount_cents = amount_cents + 1 where seq = 5;
select ck('an edit forced past the guard is detected at the exact line', (founder_ledger_verify()->>'ok') || '/' || (founder_ledger_verify()->>'broken_at_seq'), 'false/5');
update founder_ledger set amount_cents = amount_cents - 1 where seq = 5; alter table founder_ledger enable trigger founder_ledger_append_only;
select ck('with the line restored the chain verifies again', founder_ledger_verify()->>'ok', 'true');

-- ===== agreement changes: 30 days notice, prospective only =====
select mk_ref('s15', fno(15), et('2030-10-16 12:00')); select mk_ref('s16', fno(16), et('2030-10-16 12:00'));
select ck('a change with less than 30 days notice is refused', founder_publish_agreement(uid('owner'), 'Founder terms v2', repeat('Second version of the draft terms. ', 4), et('2030-10-25 00:00'), et('2030-10-18 00:00'))->>'reason', 'notice_too_short');
select ck('with 31 days notice version 2 is scheduled', (founder_publish_agreement(uid('owner'), 'Founder terms v2', repeat('Second version of the draft terms. ', 4), et('2030-11-18 00:00'), et('2030-10-18 00:00'))->>'version')::int, 2);
select ck('every founder still taking part is told, with the effective date', (select count(*) from founder_notices where kind = 'agreement_change' and effective_at = et('2030-11-18 00:00')), (select count(*) from founders where financial_status <> 'terminated'));
select refused('published terms cannot be edited', 'postgres', $$update public.founder_agreement_versions set body = 'changed'$$);
select founder_decide_agreement(user_id, 2, 'accepted', '{"via":"rehearsal"}', et('2030-10-19 00:00')) from founders where founder_no not in (15, 16);
select founder_decide_agreement(fno(16), 2, 'declined', '{"via":"rehearsal"}', et('2030-11-10 00:00'));
select sale('g1', uid('p16'), uid('s15'), 100, 5.00, et('2030-11-17 23:59:59'));
select sale('g1d', uid('p16'), uid('s16'), 100, 5.00, et('2030-11-17 23:59:59'));
select ck('until the effective date the old terms apply: both founders earn, even the one who declined', (alloc(o('g1'))).seller_founder_cents || '/' || (alloc(o('g1d'))).seller_founder_cents, '50/50');
select sale('g2', uid('p16'), uid('s15'), 100, 5.00, et('2030-11-18 00:00:00'));
select sale('g2d', uid('p16'), uid('s16'), 100, 5.00, et('2030-11-18 00:00:00'));
select ck('from the effective moment, not accepting or declining pauses new earnings', (alloc(o('g2'))).seller_state || '/' || (alloc(o('g2d'))).seller_state || '/' || (alloc(o('g2'))).seller_company_cents, 'founder_ineligible/founder_ineligible/50');
select founder_decide_agreement(fno(15), 2, 'accepted', '{"via":"rehearsal"}', et('2030-11-20 00:00'));
select sale('g3', uid('p16'), uid('s15'), 100, 5.00, et('2030-11-19 12:00'));
select sale('g4', uid('p16'), uid('s15'), 100, 5.00, et('2030-11-21 12:00'));
select ck('accepting restores earnings from that moment only; the paused sales are not paid afterwards', (alloc(o('g3'))).seller_state || '/' || (alloc(o('g4'))).seller_founder_cents || '/' || (alloc(o('g2'))).seller_founder_cents, 'founder_ineligible/50/0');
select ck('what was earned under the old terms is not reduced', (alloc(o('g1'))).seller_founder_cents || '/' || (alloc(o('g1d'))).seller_founder_cents, '50/50');
select refused('an acceptance record cannot be edited', 'postgres', $$update public.founder_agreement_decisions set decision = 'declined'$$);
select ck('acceptance keeps the exact text fingerprint that was accepted', (select d.body_sha256 = v.body_sha256 from founder_agreement_decisions d join founder_agreement_versions v on v.version = d.version where d.founder_id = fno(15) and d.version = 2), true);

-- ===== referral inactivity: 30 / 60 / 90 day warnings, 120 day expiry =====
select mk_ref('b20', fno(507), et('2030-10-16 12:00'));
select founder_inactivity_sweep(et('2030-10-16 12:00') + interval '30 days' - interval '1 second');
select ck('no warning before 30 days', (select count(*) from founder_notices where founder_id = fno(507) and kind = 'referral_inactive'), 0::bigint);
select founder_inactivity_sweep(et('2030-10-16 12:00') + interval '30 days'); select founder_inactivity_sweep(et('2030-10-16 12:00') + interval '31 days');
select ck('one warning at 30 days, not repeated daily', (select count(*) from founder_notices where founder_id = fno(507) and kind = 'referral_inactive'), 1::bigint);
select founder_inactivity_sweep(et('2030-10-16 12:00') + interval '60 days'); select founder_inactivity_sweep(et('2030-10-16 12:00') + interval '90 days');
select ck('warnings at 60 and 90 days', (select count(*) from founder_notices where founder_id = fno(507) and kind = 'referral_inactive'), 3::bigint);
select founder_inactivity_sweep(et('2030-10-16 12:00') + interval '120 days' - interval '1 second');
select ck('not expired one second before 120 days', (select buyer_expired_at is null from founder_referrals where referred_user_id = uid('b20')), true);
select founder_inactivity_sweep(et('2030-10-16 12:00') + interval '125 days');
select ck('expired at 120 days, stamped at the exact cutoff even when the pass runs later, with one notice', (select buyer_expired_at from founder_referrals where referred_user_id = uid('b20')) || '/' || (select count(*) from founder_notices where founder_id = fno(507) and kind = 'referral_expired'), (et('2030-10-16 12:00') + interval '120 days') || '/1');
select ck('the same pass expired an earlier referral whose only purchase was 121 days before', (select buyer_expired_at is not null from founder_referrals where referred_user_id = uid('b2s')), true);
select ck('and left alone one who bought again a week later', (select buyer_expired_at is null from founder_referrals where referred_user_id = uid('b2')), true);

-- ===== recognition =====
select ck('the Founder badge comes from the shared badge source with the number', (select string_agg(badge || '|' || label || '|' || tier, ',') from get_profile_badges(fno(1)) where tier = 'founder'), 'founder_diamond|Diamond Founder #1|founder');
select ck('ending financial participation keeps the recognition', (select label from get_profile_badges(fno(10)) where tier = 'founder'), 'Diamond Founder #10');
select founder_owner_action(uid('owner'), fno(2), 'revoke_recognition', 'rehearsal: misconduct policy');
select ck('recognition can be withdrawn for misconduct by the Owner, and restored', (select count(*) from get_profile_badges(fno(2)) where tier = 'founder') || '/' || (founder_owner_action(uid('owner'), fno(2), 'restore_recognition', 'rehearsal: restored')->>'ok'), '0/true');
select ck('a member who is not a founder has no founder badge', (select count(*) from get_profile_badges(uid('p1')) where tier = 'founder'), 0::bigint);
select ck('books still agree after all of the above', founder_integrity()->>'balanced', 'true');
