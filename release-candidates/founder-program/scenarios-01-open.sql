-- Part 1: off by default, access, Owner opening, agreement, who may join.
select ck('program starts fully off', (select enrollment_open or referrals_enabled or earnings_enabled or payouts_enabled or spins_enabled or seller_bonus_enabled or buyer_credit_enabled from founder_program_settings), false);
select mk_user('owner', et('2030-10-01 09:00')); insert into user_roles (user_id, role) values (uid('owner'), 'owner');
select mk_user('admin', et('2030-10-01 09:00')); insert into user_roles (user_id, role) values (uid('admin'), 'admin');
select mk_user('early', et('2030-10-10 09:00'));
select ck('joining is refused while the campaign is closed', founder_join(uid('early'), keys('early'), '{}', null, '{}', et('2030-10-15 12:00'))->>'reason', 'closed');
select ck('a referral is refused while referrals are off', founder_attribute(uid('early'), 'ABCDEFGH', keys('early'), '{}', et('2030-10-15 12:00'))->>'reason', 'closed');
select ck('a sale is ignored while earnings are off', founder_record_sale(gen_random_uuid()), 'off');
select ck('the daily pass does nothing while earnings are off', founder_daily_reconcile()->>'reason', 'off');
-- browsers reach nothing
select refused('a visitor cannot read founders', 'anon', 'select 1 from public.founders');
select refused('a member cannot read founders', 'authenticated', 'select 1 from public.founders');
select refused('a member cannot read the ledger', 'authenticated', 'select 1 from public.founder_ledger');
select refused('a member cannot read company savings', 'authenticated', 'select 1 from public.founder_company_sources');
select refused('a member cannot read balances', 'authenticated', 'select 1 from public.founder_bucket_balances');
select refused('a member cannot read program settings', 'authenticated', 'select 1 from public.founder_program_settings');
select refused('a member cannot write a founder row', 'authenticated', $$insert into public.founders (user_id, founder_no, tier, referral_code) values (gen_random_uuid(), 1, 'diamond', 'X')$$);
select refused('a member cannot call the join step directly', 'authenticated', $$select public.founder_join(gen_random_uuid(), '{}', '{}', null)$$);
select refused('a member cannot call the transfer step', 'authenticated', $$select public.founder_company_transfer(gen_random_uuid(), 1, 'because', 'k', true)$$);
select refused('a member cannot change settings', 'authenticated', $$select public.founder_set_settings(gen_random_uuid(), '{"enrollment_open":true}', 'because')$$);
select refused('a member cannot post to the ledger', 'authenticated', $$select public.founder_post('company', null, null, null, null, 'correction', null, 'reconciled', 100, 'x', null, 'k')$$);
select refused('a visitor cannot read the company position', 'anon', 'select public.founder_company_position()');
-- Owner only
select refused('an administrator cannot change settings', 'postgres', format($$select public.founder_set_settings(%L, '{"enrollment_open":true}', 'trying')$$, uid('admin')));
select refused('the Owner must give a reason', 'postgres', format($$select public.founder_set_settings(%L, '{"enrollment_open":true}', '')$$, uid('owner')));
select refused('tier percentages are not a setting', 'postgres', format($$select public.founder_set_settings(%L, '{"diamond_bps":2000}', 'trying it')$$, uid('owner')));
select refused('the hold cannot be set under 30 days', 'postgres', format($$select public.founder_set_settings(%L, '{"hold_days":7}', 'trying it')$$, uid('owner')));
select refused('termination notice cannot be set under 30 days', 'postgres', format($$select public.founder_set_settings(%L, '{"termination_notice_days":10}', 'trying it')$$, uid('owner')));
select ck('the Owner opens the campaign', (founder_set_settings(uid('owner'), '{"enrollment_open":true,"referrals_enabled":true,"earnings_enabled":true}', 'rehearsal opening')->>'enrollment_open')::boolean, true);
select ck('each settings change is kept with who and why', (select count(*) from founder_program_settings_history where changed_by = uid('owner') and reason = 'rehearsal opening'), 1::bigint);
select refused('settings history cannot be edited', 'postgres', 'update public.founder_program_settings_history set reason = ''x''');
-- agreement version 1
select refused('an administrator cannot publish terms', 'postgres', format($$select public.founder_publish_agreement(%L, 'Terms', repeat('x', 60), now())$$, uid('admin')));
select ck('the Owner publishes version 1 of the terms', (founder_publish_agreement(uid('owner'), 'Founder terms', repeat('Founder terms draft pending legal review. ', 4), et('2030-10-01 00:00'), et('2030-10-01 00:00'))->>'version')::int, 1);
-- who may join
select ck('joining needs the current terms accepted', founder_join(uid('early'), keys('early'), '{}', null, '{}', et('2030-10-15 12:00'))->>'reason', 'agreement_required');
select mk_user('unverified', et('2030-10-10 09:00'), false);
select ck('an unverified member cannot join', founder_join(uid('unverified'), keys('unverified'), '{}', 1, '{}', et('2030-10-15 12:00'))->>'reason', 'not_verified');
select ck('email alone is not enough', founder_join(uid('early'), array['email:early'], '{}', 1, '{}', et('2030-10-15 12:00'))->>'reason', 'not_verified');
select mk_user('suspended', et('2030-10-10 09:00'));
insert into user_suspensions (user_id, username, reason, by_admin_id) values (uid('suspended'), 'suspended', 'rehearsal', uid('owner'));
select ck('a suspended member cannot join', founder_join(uid('suspended'), keys('suspended'), '{}', 1, '{}', et('2030-10-15 12:00'))->>'reason', 'not_in_good_standing');
select ck('someone with no account cannot join', founder_join(gen_random_uuid(), keys('ghost'), '{}', 1, '{}', et('2030-10-15 12:00'))->>'reason', 'no_account');
