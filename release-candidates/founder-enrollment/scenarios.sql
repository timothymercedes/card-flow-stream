-- Enrollment by application, Owner approval, classification, limits and conflict-of-interest protection.
create function public.code(_no integer) returns text language sql stable as $$ select referral_code from public.founders where founder_no = _no $$;
create function public.app(_name text) returns uuid language sql stable as $$ select id from public.founder_applications where user_id = public.uid(_name) order by submitted_at desc, id limit 1 $$;
create function public.appst(_name text) returns text language sql stable as $$ select status from public.founder_applications where id = public.app(_name) $$;
select mk_user('owner', et('2030-09-01 09:00')); insert into user_roles (user_id, role) values (uid('owner'), 'owner');
select mk_user('admin', et('2030-09-01 09:00')); insert into user_roles (user_id, role) values (uid('admin'), 'admin');
select mk_user('mod', et('2030-09-01 09:00')); insert into user_roles (user_id, role) values (uid('mod'), 'moderator');
select mk_user('legend', et('2030-09-01 09:00')); insert into user_roles (user_id, role) values (uid('legend'), 'admin');   -- an Administrator who becomes a Legendary Founder
select mk_user('amy', et('2030-09-10 09:00')); select mk_user('bob', et('2030-09-10 09:00')); select mk_user('cat', et('2030-09-10 09:00'));
select mk_user('dan', et('2030-09-10 09:00')); select mk_user('eve', et('2030-09-10 09:00')); select mk_user('noemail', et('2030-09-10 09:00'), false);
select mk_user('p1', et('2030-09-10 09:00')); select mk_user('p2', et('2030-09-10 09:00'));
insert into public.notification_preferences(user_id) select id from auth.users on conflict do nothing;

-- ===== closed by default; nothing granted without the Owner =====
select ck('applications are refused while closed', founder_apply(uid('amy'), keys('amy'), '{}', 'hi', null)->>'reason', 'closed');
select ck('claiming a number without approval no longer exists', founder_join(uid('amy'), keys('amy'), '{}', null)->>'reason', 'approval_required');
select refused('a founder row cannot be written without an Owner approval, even by the server', 'postgres', format($$insert into public.founders (user_id, founder_no, tier, referral_code) values (%L, 1, 'diamond', 'AAAAAAAA')$$, uid('amy')));
select refused('naming an Owner as approver without an Owner step is refused', 'postgres', format($$insert into public.founders (user_id, founder_no, tier, referral_code, approved_by) values (%L, 1, 'diamond', 'AAAAAAAA', %L)$$, uid('amy'), uid('owner')));
select refused('a visitor cannot read applications', 'anon', 'select 1 from public.founder_applications');
select refused('a member cannot read applications', 'authenticated', 'select 1 from public.founder_applications');
select refused('a member cannot write an application row', 'authenticated', format($$insert into public.founder_applications (user_id) values (%L)$$, uid('amy')));
select refused('a member cannot call apply directly', 'authenticated', format($$select public.founder_apply(%L, '{}', '{}', null, null)$$, uid('amy')));
select refused('a member cannot call the decision step', 'authenticated', format($$select public.founder_decide_application(%L, gen_random_uuid(), 'approve', 'because')$$, uid('amy')));
select refused('a member cannot call the enroll step', 'authenticated', format($$select public.founder_enroll(%L, '{}', '{}', 'legendary', null, null, '{}', %L, null, now())$$, uid('amy'), uid('owner')));
select refused('a member cannot call the manage step', 'authenticated', format($$select public.founder_owner_manage(%L, %L, 'set_classification', 'because', '{"classification":"legendary"}')$$, uid('owner'), uid('amy')));
select refused('a member cannot call invite', 'authenticated', format($$select public.founder_invite(%L, %L, 'legendary', null, 'because')$$, uid('owner'), uid('amy')));
select refused('a member cannot change the enrollment limit', 'authenticated', format($$select public.founder_set_enrollment(%L, '{"enrollment_limit":null}', 'because')$$, uid('owner')));
select refused('a member cannot read the individual limit step', 'authenticated', format($$select public.founder_cap_cents(%L)$$, uid('amy')));

-- ===== the Owner opens applications (enrollment only; every money switch stays off) =====
select ck('the Owner opens applications and referrals', (founder_set_settings(uid('owner'), '{"enrollment_open":true,"referrals_enabled":true}', 'open applications')->>'enrollment_open')::boolean, true);
select ck('earnings, payouts and spins are still off', (select earnings_enabled or payouts_enabled or spins_enabled or seller_bonus_enabled or buyer_credit_enabled from founder_program_settings), false);
select ck('the Owner publishes version 1 of the terms', (founder_publish_agreement(uid('owner'), 'Founder terms', repeat('Founder terms draft pending legal review. ', 4), et('2030-10-01 00:00'), et('2030-10-01 00:00'))->>'version')::int, 1);
select ck('applying needs the current terms accepted', founder_apply(uid('amy'), keys('amy'), '{}', 'hi', null, '{}', et('2030-10-05 10:00'))->>'reason', 'agreement_required');
select ck('an unconfirmed email cannot apply', founder_apply(uid('noemail'), keys('noemail'), '{}', 'hi', 1, '{}', et('2030-10-05 10:00'))->>'reason', 'not_verified');
select ck('someone with no account cannot apply', founder_apply(gen_random_uuid(), '{}', '{}', 'hi', 1, '{}', et('2030-10-05 10:00'))->>'reason', 'no_account');
select ck('the Owner does not apply to their own program', founder_apply(uid('owner'), keys('owner'), '{}', 'hi', 1, '{}', et('2030-10-05 10:00'))->>'reason', 'owner');
select ck('a member applies and is pending', founder_apply(uid('amy'), keys('amy'), '{}', 'I run a card shop', 1, '{"via":"web"}', et('2030-10-05 10:00'))->>'status', 'pending');
select ck('applying grants nothing', (select count(*) from founders), 0::bigint);
select ck('no badge before approval', (select count(*) from get_profile_badges(uid('amy')) where tier = 'founder'), 0::bigint);
select ck('a second application while one is open is refused', founder_apply(uid('amy'), keys('amy'), '{}', 'again', 1, '{}', et('2030-10-05 11:00'))->>'reason', 'already_applied');
select ck('the Owner is told about the new application', (select count(*) from notifications where user_id = uid('owner') and body like 'New Founder application from @amy%' and type = 'system'), 1::bigint);
select ck('administrators are not told', (select count(*) from notifications where user_id in (uid('admin'), uid('legend')) and body like 'New Founder application%'), 0::bigint);
select ck('the application is in the audit trail', (select count(*) from founder_audit where action = 'applied' and target = uid('amy')::text), 1::bigint);

-- ===== only the Owner decides =====
select refused('an administrator cannot approve', 'postgres', format($$select public.founder_decide_application(%L, %L, 'approve', 'looks good')$$, uid('admin'), app('amy')));
select refused('a moderator cannot reject', 'postgres', format($$select public.founder_decide_application(%L, %L, 'reject', 'no thanks')$$, uid('mod'), app('amy')));
select ck('the Owner must give a reason', founder_decide_application(uid('owner'), app('amy'), 'approve', '')->>'reason', 'reason_required');
select ck('the Owner approves: Founder #1', (founder_decide_application(uid('owner'), app('amy'), 'approve', 'good fit', 'founder', null, et('2030-10-06 10:00'))->>'founder_no')::int, 1);
select ck('the application is approved and kept', appst('amy'), 'approved');
select ck('a new Founder is an ordinary Founder, never Legendary', (select classification || '/' || coalesce(monthly_cap_cents::text, 'program') from founders where user_id = uid('amy')), 'founder/program');
select ck('the terms accepted when applying are recorded at approval', (select count(*) from founder_agreement_decisions where founder_id = uid('amy') and version = 1 and decision = 'accepted'), 1::bigint);
select ck('the badge appears after approval', (select label from get_profile_badges(uid('amy')) where tier = 'founder'), 'Diamond Founder #1');
select ck('a unique permanent referral code exists', (select length(referral_code) from founders where user_id = uid('amy')), 8);
select ck('the member is told', (select count(*) from notifications where user_id = uid('amy') and body like 'Your Founder application was approved%'), 1::bigint);
select ck('a decided application cannot be decided again', founder_decide_application(uid('owner'), app('amy'), 'reject', 'changed mind')->>'reason', 'already_decided');
select refused('a decided application cannot be edited', 'postgres', format($$update public.founder_applications set status = 'pending' where id = %L$$, app('amy')));
select refused('an application cannot be deleted', 'postgres', 'delete from public.founder_applications');
select ck('a founder cannot apply again', founder_apply(uid('amy'), keys('amy'), '{}', 'x', 1, '{}', et('2030-10-07 10:00'))->>'reason', 'already_founder');
-- reject / waitlist / withdraw
select founder_apply(uid('bob'), keys('bob'), '{}', 'please', 1, '{}', et('2030-10-07 10:00'));
select ck('the Owner waitlists', (founder_decide_application(uid('owner'), app('bob'), 'waitlist', 'later this year', 'founder', null, et('2030-10-07 12:00'))->>'ok')::boolean, true);
select ck('waitlisted grants nothing', appst('bob') || '/' || (select count(*) from founders where user_id = uid('bob')), 'waitlisted/0');
select ck('the Owner rejects from the waitlist', (founder_decide_application(uid('owner'), app('bob'), 'reject', 'not this time', 'founder', null, et('2030-10-08 12:00'))->>'ok')::boolean, true);
select ck('a rejected member cannot re-apply at once', founder_apply(uid('bob'), keys('bob'), '{}', 'again', 1, '{}', et('2030-10-09 10:00'))->>'reason', 'recently_rejected');
select ck('a rejected member can apply again after 30 days', founder_apply(uid('bob'), keys('bob'), '{}', 'again', 1, '{}', et('2030-11-10 10:00'))->>'status', 'pending');
select ck('a member withdraws their own application', (founder_withdraw_application(uid('bob'), et('2030-11-10 11:00'))->>'ok')::boolean, true);
select ck('a second account of the same verified person cannot apply', founder_apply(uid('cat'), keys('amy'), '{}', 'x', 1, '{}', et('2030-10-09 10:00'))->>'reason', 'duplicate_person');
insert into user_suspensions (user_id, username, reason, by_admin_id) values (uid('eve'), 'eve', 'rehearsal', uid('owner'));
select ck('a suspended member cannot apply', founder_apply(uid('eve'), keys('eve'), '{}', 'x', 1, '{}', et('2030-10-09 10:00'))->>'reason', 'not_in_good_standing');

-- ===== Legendary Founder: Owner only, by invitation =====
select refused('an administrator cannot invite', 'postgres', format($$select public.founder_invite(%L, %L, 'legendary', 100000, 'my friend')$$, uid('admin'), uid('legend')));
select refused('an administrator cannot invite themselves', 'postgres', format($$select public.founder_invite(%L, %L, 'legendary', 100000, 'myself')$$, uid('legend'), uid('legend')));
select ck('the Owner invites an Administrator as Legendary Founder with a $1,000 limit', (founder_invite(uid('owner'), uid('legend'), 'legendary', 100000, 'approved Legendary Founder', et('2030-10-10 10:00'))->>'ok')::boolean, true);
select ck('an invitation grants nothing until accepted', (select count(*) from founders where user_id = uid('legend')), 0::bigint);
select ck('accepting needs the current terms', founder_answer_invite(uid('legend'), keys('legend'), '{}', true, null, '{}', et('2030-10-10 11:00'))->>'reason', 'agreement_required');
select ck('the invited member accepts: Founder #2', (founder_answer_invite(uid('legend'), keys('legend'), '{}', true, 1, '{}', et('2030-10-10 11:00'))->>'founder_no')::int, 2);
select ck('classification and individual limit come from the Owner''s invitation', (select classification || '/' || monthly_cap_cents from founders where user_id = uid('legend')), 'legendary/100000');
select ck('the Legendary Founder badge shows', (select label from get_profile_badges(uid('legend')) where tier = 'founder'), 'Legendary Founder');
select ck('the staff badge still shows beside it', (select count(*) from get_profile_badges(uid('legend')) where badge = 'admin'), 1::bigint);
select ck('someone not invited has nothing to accept', founder_answer_invite(uid('dan'), keys('dan'), '{}', true, 1)->>'reason', 'no_invitation');
select founder_invite(uid('owner'), uid('dan'), 'founder', null, 'invited by the Owner', et('2030-10-10 12:00'));
select ck('an invitation can be declined', (founder_answer_invite(uid('dan'), keys('dan'), '{}', false, null, '{}', et('2030-10-10 13:00'))->>'declined')::boolean, true);

-- ===== an Administrator who is a Legendary Founder cannot use staff rights on Founder records =====
select refused('cannot raise their own monthly limit', 'postgres', format($$select public.founder_owner_manage(%L, %L, 'set_monthly_cap', 'more please', '{"cents":500000}')$$, uid('legend'), uid('legend')));
select refused('cannot change another founder''s classification', 'postgres', format($$select public.founder_owner_manage(%L, %L, 'set_classification', 'promote', '{"classification":"legendary"}')$$, uid('legend'), uid('amy')));
select refused('cannot suspend another founder', 'postgres', format($$select public.founder_owner_manage(%L, %L, 'suspend', 'rival founder')$$, uid('legend'), uid('amy')));
select refused('cannot approve an application', 'postgres', format($$select public.founder_decide_application(%L, %L, 'approve', 'a friend')$$, uid('legend'), (select id from founder_applications where user_id = uid('bob') order by submitted_at limit 1)));
select refused('cannot change program settings', 'postgres', format($$select public.founder_set_settings(%L, '{"monthly_cap_cents":9999999}', 'more for me')$$, uid('legend')));
select refused('cannot change the enrollment limit', 'postgres', format($$select public.founder_set_enrollment(%L, '{"enrollment_limit":null}', 'open it up')$$, uid('legend')));
select refused('cannot void a referral', 'postgres', format($$select public.founder_void_referral(%L, 'void_fraud', %L, 'remove a rival referral')$$, uid('p1'), uid('legend')));
select refused('cannot use the review, reinstatement or recognition actions', 'postgres', format($$select public.founder_owner_action(%L, %L, 'reinstate', 'restore myself')$$, uid('legend'), uid('legend')));
select refused('cannot move company savings', 'postgres', format($$select public.founder_company_transfer(%L, 100, 'to me please', 'k1', true)$$, uid('legend')));
select refused('cannot publish terms', 'postgres', format($$select public.founder_publish_agreement(%L, 'Terms', repeat('x', 60), now())$$, uid('legend')));
select refused('a direct write to their own classification is refused by the database', 'postgres', format($$update public.founders set classification = 'founder', monthly_cap_cents = 99999999 where user_id = %L$$, uid('legend')));
select refused('a direct write naming themselves as the actor is refused', 'postgres', format($$select set_config('founder.owner_actor', %L, true); update public.founders set monthly_cap_cents = 99999999 where user_id = %L$$, uid('legend'), uid('legend')));
select refused('a direct write naming the Owner cannot change the Owner''s own record', 'postgres', format($$select public.founder_owner_manage(%L, %L, 'suspend', 'self manage')$$, uid('owner'), uid('owner')));
select refused('as a signed-in member they cannot read founders', 'authenticated', 'select 1 from public.founders');
select refused('as a signed-in member they cannot read the ledger', 'authenticated', 'select 1 from public.founder_ledger');
select refused('as a signed-in member they cannot read the audit trail', 'authenticated', 'select 1 from public.founder_audit');
select ck('after every attempt the record is unchanged', (select classification || '/' || monthly_cap_cents || '/' || financial_status from founders where user_id = uid('legend')), 'legendary/100000/active');

-- ===== Owner management =====
select ck('the Owner upgrades a Founder to Legendary', (founder_owner_manage(uid('owner'), uid('amy'), 'set_classification', 'earned it', '{"classification":"legendary"}')->>'ok')::boolean, true);
select ck('and back to Founder', (founder_owner_manage(uid('owner'), uid('amy'), 'set_classification', 'correction', '{"classification":"founder"}')->>'ok')::boolean, true);
select ck('the Owner sets an individual limit and a compensation note', (founder_owner_manage(uid('owner'), uid('amy'), 'set_monthly_cap', 'individual agreement', '{"cents":75000}')->>'ok')::boolean and (founder_owner_manage(uid('owner'), uid('amy'), 'set_agreement_note', 'individual agreement', '{"note":"$750 monthly limit by agreement"}')->>'ok')::boolean, true);
select ck('the individual limit is used for that founder only', founder_cap_cents(uid('amy')) || '/' || founder_cap_cents(uid('legend')) || '/' || (select monthly_cap_cents from founder_program_settings), '75000/100000/50000');
select founder_owner_manage(uid('owner'), uid('amy'), 'set_monthly_cap', 'back to standard', '{}');
select ck('clearing it returns to the program limit', founder_cap_cents(uid('amy')), 50000::bigint);
select ck('every Owner step is in the audit trail with the reason', (select count(*) from founder_audit where actor_id = uid('owner') and target = uid('amy')::text and action like 'owner_set_%' and details->>'reason' is not null), 5::bigint);
select ck('the enrollment limit can be set', (founder_set_enrollment(uid('owner'), '{"enrollment_limit":2,"monthly_budget_cents":250000}', 'small pilot')->>'enrollment_limit')::int, 2);
select ck('at the limit a new application is waitlisted', founder_apply(uid('cat'), keys('cat'), '{}', 'me too', 1, '{}', et('2030-10-12 10:00'))->>'status', 'waitlisted');
select ck('at the limit approval is refused', founder_decide_application(uid('owner'), app('cat'), 'approve', 'try anyway', 'founder', null, et('2030-10-12 11:00'))->>'reason', 'full');
select ck('unlimited enrollment', founder_set_enrollment(uid('owner'), '{"enrollment_limit":null}', 'no limit')->>'enrollment_limit', null::text);
select ck('then the waitlisted member is approved: Founder #3', (founder_decide_application(uid('owner'), app('cat'), 'approve', 'room now', 'founder', null, et('2030-10-12 12:00'))->>'founder_no')::int, 3);
select ck('settings history kept the limit changes', (select count(*) from founder_program_settings_history where reason in ('small pilot', 'no limit')), 2::bigint);

-- ===== referral links =====
select ck('a founder cannot refer themselves', founder_attribute(uid('amy'), code(1), keys('amy'), '{}', et('2030-10-13 10:00'))->>'reason', 'related');
select ck('a new member is attributed through the code', (founder_attribute(mk_user('r1', et('2030-10-13 09:00')), code(2), keys('r1'), '{}', et('2030-10-13 10:00'))->>'ok')::boolean, true);
select ck('a second code never replaces the first', founder_attribute(uid('r1'), code(1), keys('r1'), '{}', et('2030-10-13 11:00'))->>'reason', 'already_attributed');
update profiles set username = 'legend_renamed' where id = uid('legend'); update profiles set username = 'r1_renamed' where id = uid('r1');
select ck('renaming keeps the code and the referral', (select referral_code = code(2) from founders where user_id = uid('legend')) and (select founder_id = uid('legend') from founder_referrals where referred_user_id = uid('r1')), true);
select refused('a referral cannot be moved to another founder', 'postgres', format($$update public.founder_referrals set founder_id = %L where referred_user_id = %L$$, uid('amy'), uid('r1')));
select refused('a founder number or code cannot be changed', 'postgres', format($$select set_config('founder.owner_actor', %L, true); update public.founders set referral_code = 'ZZZZZZZZ' where user_id = %L$$, uid('owner'), uid('amy')));

-- ===== individual monthly limit where shares are calculated (earnings switched on for the rehearsal only) =====
select founder_set_settings(uid('owner'), '{"earnings_enabled":true}', 'rehearsal earnings');
select founder_attribute(mk_user('r2', et('2030-10-13 09:00')), code(1), keys('r2'), '{}', et('2030-10-13 10:00'));
create table public.t_o (k text primary key, id uuid); create function public.o(_k text) returns uuid language sql stable as $$ select id from public.t_o where k = _k $$;
insert into t_o values ('legend', mk_order(uid('p1'), uid('r1'), 100000, 6000.00, et('2030-10-20 10:00')));
insert into t_o values ('amy', mk_order(uid('p2'), uid('r2'), 100000, 6000.00, et('2030-10-20 10:00')));
select ck('Legendary Founder with a $1,000 limit earns the full $600 share', (select seller_founder_cents || '/' || seller_company_cents from founder_sale_allocations where order_id = o('legend')), '60000/0');
select ck('a Founder on the $500 program limit earns $500; the rest goes to company savings', (select seller_founder_cents || '/' || seller_company_cents from founder_sale_allocations where order_id = o('amy')), '50000/10000');
insert into t_o values ('legend2', mk_order(uid('p1'), uid('r1'), 100000, 6000.00, et('2030-10-21 10:00')));
select ck('the $1,000 limit is still a limit', (select seller_founder_cents || '/' || seller_company_cents from founder_sale_allocations where order_id = o('legend2')), '40000/20000');
select ck('the books agree and no month is over its own limit', (founder_integrity()->>'balanced') || '/' || (founder_integrity()->>'months_over_cap'), 'true/0');
-- suspend / remove
select ck('the Owner suspends a founder', (founder_owner_manage(uid('owner'), uid('amy'), 'suspend', 'conduct review', '{}', et('2030-11-01 09:00'))->>'ok')::boolean, true);
insert into t_o values ('amy2', mk_order(uid('p2'), uid('r2'), 100, 5.00, et('2030-11-02 10:00')));
select ck('a suspended founder earns nothing new; the share goes to company savings', (select seller_founder_cents || '/' || seller_company_cents from founder_sale_allocations where order_id = o('amy2')), '0/50');
select ck('what was earned before is unchanged', founder_month_earned(uid('amy'), '2030-10-01'), 50000::bigint);
select ck('the Owner lifts the suspension', (founder_owner_manage(uid('owner'), uid('amy'), 'unsuspend', 'review closed', '{}', et('2030-11-03 09:00'))->>'ok')::boolean, true);
insert into t_o values ('amy3', mk_order(uid('p2'), uid('r2'), 100, 5.00, et('2030-11-04 10:00')));
select ck('earning restarts from then', (select seller_founder_cents from founder_sale_allocations where order_id = o('amy3')), 50::bigint);
select ck('the Owner removes a founder', (founder_owner_manage(uid('owner'), uid('cat'), 'remove', 'left the program', '{}', et('2030-11-05 09:00'))->>'ok')::boolean, true);
select ck('a removed founder shows no badge and the record is kept', (select count(*) from get_profile_badges(uid('cat')) where tier = 'founder') || '/' || (select count(*) from founders where user_id = uid('cat')), '0/1');
select refused('a founder is never deleted', 'postgres', format($$delete from public.founders where user_id = %L$$, uid('cat')));
select founder_owner_manage(uid('owner'), uid('cat'), 'restore', 'returned', '{}', et('2030-11-06 09:00'));
select ck('the Owner restores them and the badge returns', (select count(*) from get_profile_badges(uid('cat')) where tier = 'founder'), 1::bigint);
select ck('founders were told about suspension, removal and restoration', (select count(*) from founder_notices where kind in ('owner_suspended','owner_unsuspended','removed','restored')), 4::bigint);
-- an invitation from someone who is no longer the Owner is void
select mk_user('late', et('2030-09-10 09:00')); select founder_invite(uid('owner'), uid('late'), 'legendary', 100000, 'invited', et('2030-11-07 09:00'));
select mk_user('owner2', et('2030-09-01 09:00')); delete from user_roles where user_id = uid('owner'); insert into user_roles (user_id, role) values (uid('owner2'), 'owner');
select ck('an invitation stops working when the inviter is no longer the Owner', founder_answer_invite(uid('late'), keys('late'), '{}', true, 1, '{}', et('2030-11-08 09:00'))->>'reason', 'invitation_expired');
delete from user_roles where user_id = uid('owner2'); insert into user_roles (user_id, role) values (uid('owner'), 'owner');
select founder_set_settings(uid('owner'), '{"earnings_enabled":false}', 'rehearsal earnings off');
