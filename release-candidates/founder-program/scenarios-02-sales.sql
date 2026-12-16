-- Part 2: referrals, sale shares, caps, refunds, release, withdrawals, fraud, company savings, ledger.
create function public.code(_no integer) returns text language sql stable as $$ select referral_code from public.founders where founder_no = _no $$;
create function public.fname(_no integer) returns text language sql stable as $$ select name from public.t_users where id = public.fno(_no) $$;
create function public.alloc(_order uuid) returns public.founder_sale_allocations language sql stable as $$ select * from public.founder_sale_allocations where order_id = _order $$;
create function public.lines(_order uuid) returns bigint language sql stable as $$ select count(*) from public.founder_ledger where order_id = _order $$;
create function public.csrc(_founder uuid, _reason text) returns bigint language sql stable as $$
  select coalesce(sum(gross_cents - reversed_cents), 0)::bigint from public.founder_company_sources where source_founder_id = _founder and (_reason is null or reason = _reason) $$;
create table public.t_o (k text primary key, id uuid);
create function public.o(_k text) returns uuid language sql stable as $$ select id from public.t_o where k = _k $$;
create function public.sale(_k text, _buyer uuid, _seller uuid, _amount numeric, _commission numeric, _paid timestamptz, _listing uuid default null) returns uuid language plpgsql as $$
declare v uuid := public.mk_order(_buyer, _seller, _amount, _commission, _paid, _listing); begin insert into public.t_o values (_k, v); return v; end $$;
select mk_user('p' || g, et('2030-10-10 09:00')) from generate_series(1, 30) g;   -- ordinary members nobody referred

-- ===== attribution =====
select ck('an unknown code is refused', founder_attribute(mk_user('a_bad', et('2030-10-16 09:00')), 'NOPE1234', keys('a_bad'), '{}', et('2030-10-16 12:00'))->>'reason', 'invalid_code');
select ck('a founder cannot refer themselves', founder_attribute(fno(1), code(1), keys('someone'), '{}', et('2030-10-16 12:00'))->>'reason', 'related');
select mk_user('a_linked', et('2030-10-16 09:00'));
insert into account_link_reviews (user_a, user_b, status) values (least(fno(1), uid('a_linked')), greatest(fno(1), uid('a_linked')), 'confirmed_duplicate');
select ck('an account confirmed as the same person is refused', founder_attribute(uid('a_linked'), code(1), keys('a_linked'), '{}', et('2030-10-16 12:00'))->>'reason', 'related');
select ck('an account sharing the founder''s verified phone is refused', founder_attribute(mk_user('a_phone', et('2030-10-16 09:00')), code(1), array['phone:' || fname(1), 'email:a_phone'], '{}', et('2030-10-16 12:00'))->>'reason', 'related');
select ck('an unverified member cannot be attributed', founder_attribute(mk_user('a_unv', et('2030-10-16 09:00'), false), code(1), keys('a_unv'), '{}', et('2030-10-16 12:00'))->>'reason', 'not_verified');
select ck('an account older than the campaign is not a new referral', founder_attribute(mk_user('a_old', '2020-01-01'), code(1), keys('a_old'), '{}', et('2030-10-16 12:00'))->>'reason', 'not_new');
select ck('an account past the attribution window is refused', founder_attribute(mk_user('a_late', et('2030-10-16 09:00')), code(1), keys('a_late'), '{}', et('2030-11-20 12:00'))->>'reason', 'not_new');
select mk_user('a_bought', et('2030-10-16 09:00')); select mk_order(uid('a_bought'), uid('p1'), 20, 1, et('2030-10-16 10:00'));
select ck('a member who already bought is not a new referral', founder_attribute(uid('a_bought'), code(1), keys('a_bought'), '{}', et('2030-10-16 12:00'))->>'reason', 'not_new');
select ck('refused attempts leave no referral', (select count(*) from founder_referrals), 0::bigint);
select ck('a valid first referral is recorded', (founder_attribute(mk_user('b1', et('2030-10-16 09:00')), code(1), keys('b1'), '{}', et('2030-10-16 12:00'))->>'ok')::boolean, true);
select ck('a second code never replaces the first', founder_attribute(uid('b1'), code(2), keys('b1'), '{}', et('2030-10-16 13:00'))->>'reason', 'already_attributed');
select ck('the referral still belongs to the first founder', (select founder_id from founder_referrals where referred_user_id = uid('b1')), fno(1));
select ck('a second account of the same verified person is refused', founder_attribute(mk_user('b1_again', et('2030-10-16 09:00')), code(2), keys('b1'), '{}', et('2030-10-16 13:00'))->>'reason', 'duplicate_person');
select refused('a referral cannot be moved to another founder', 'postgres', format('update public.founder_referrals set founder_id = %L where referred_user_id = %L', fno(2), uid('b1')));
select refused('a referral cannot be deleted', 'postgres', format('delete from public.founder_referrals where referred_user_id = %L', uid('b1')));
select refused('a founder number cannot be changed', 'postgres', 'update public.founders set founder_no = 1000 - founder_no + 1');
select refused('a founder tier cannot be changed', 'postgres', $$update public.founders set tier = 'diamond' where founder_no = 900$$);
select refused('a founder cannot be deleted', 'postgres', 'delete from public.founders where founder_no = 1000');

-- ===== shares =====
-- seller side only, Diamond: 10% of a $5.00 commission
select mk_ref('s1', fno(1), et('2030-10-16 12:00'));
select sale('s1', uid('p1'), uid('s1'), 100, 5.00, et('2030-10-20 10:00'));
select ck('seller referred by a Diamond founder: 10% of the $5.00 commission is 50 cents', (alloc(o('s1'))).seller_founder_cents, 50::bigint);
select ck('it is pending, not available', bal(fno(1), 'pending') || '/' || bal(fno(1), 'available'), '50/0');
select ck('the share is of commission, never of the $100 sale', (alloc(o('s1'))).final_commission_cents, 500::bigint);
select ck('the terms version in force at payment is recorded', (alloc(o('s1'))).seller_agreement_version, 1);
-- buyer side only, Gold: 7.5% of $5.00 = 37.5 -> 37
select mk_ref('b2', fno(101), et('2030-10-16 12:00'));
select sale('b2', uid('b2'), uid('p2'), 100, 5.00, et('2030-10-20 10:00'));
select ck('buyer referred by a Gold founder: 7.5% of $5.00 rounds down to 37 cents', (alloc(o('b2'))).buyer_founder_cents, 37::bigint);
-- Silver
select mk_ref('b2s', fno(501), et('2030-10-16 12:00'));
select sale('b2s', uid('b2s'), uid('p2'), 100, 5.00, et('2030-10-20 10:00'));
select ck('buyer referred by a Silver founder: 5% of $5.00 is 25 cents', (alloc(o('b2s'))).buyer_founder_cents, 25::bigint);
-- two different founders: half of each one's own tier
select mk_ref('b3', fno(3), et('2030-10-16 12:00')); select mk_ref('s3', fno(503), et('2030-10-16 12:00'));
select sale('d3', uid('b3'), uid('s3'), 100, 5.00, et('2030-10-20 10:00'));
select ck('two founders: the Diamond buyer side gets half of 10% (25) and the Silver seller side half of 5% (12)', (alloc(o('d3'))).buyer_founder_cents || '/' || (alloc(o('d3'))).seller_founder_cents, '25/12');
select ck('together they stay under 10% of the commission', (select buyer_founder_cents + seller_founder_cents + buyer_company_cents + seller_company_cents <= final_commission_cents / 10 from alloc(o('d3'))), true);
-- two Diamond founders on $9.99: 49 + 49 = 98 <= 99
select mk_ref('b3b', fno(12), et('2030-10-16 12:00')); select mk_ref('s3b', fno(13), et('2030-10-16 12:00'));
select sale('d3b', uid('b3b'), uid('s3b'), 200, 9.99, et('2030-10-20 10:00'));
select ck('two Diamond founders on a $9.99 commission: 49 + 49, never above the 99-cent ceiling', (alloc(o('d3b'))).buyer_founder_cents || '+' || (alloc(o('d3b'))).seller_founder_cents, '49+49');
-- the same founder on both sides: one full share
select mk_ref('b4', fno(4), et('2030-10-16 12:00')); select mk_ref('s4', fno(4), et('2030-10-16 12:00'));
select sale('same4', uid('b4'), uid('s4'), 100, 5.00, et('2030-10-20 10:00'));
select ck('same founder on both sides earns one full share, not two', (alloc(o('same4'))).seller_founder_cents || '/' || (alloc(o('same4'))).buyer_founder_cents || '/' || (alloc(o('same4'))).buyer_state, '50/0/same_founder');
select ck('and the founder balance shows it once', bal(fno(4), 'pending'), 50::bigint);
-- rounding
select mk_ref('b7', fno(102), et('2030-10-16 12:00'));
select sale('r7', uid('b7'), uid('p3'), 66.60, 3.33, et('2030-10-20 10:00'));
select ck('Gold on a $3.33 commission: 24.975 rounds down to 24', (alloc(o('r7'))).buyer_founder_cents, 24::bigint);
select mk_ref('b7b', fno(103), et('2030-10-16 12:00')); select mk_ref('s7b', fno(104), et('2030-10-16 12:00'));
select sale('r7b', uid('b7b'), uid('s7b'), 66.60, 3.33, et('2030-10-20 10:00'));
select ck('two Gold founders on $3.33: 12 cents each', (alloc(o('r7b'))).buyer_founder_cents || '/' || (alloc(o('r7b'))).seller_founder_cents, '12/12');
select sale('tiny', uid('b7'), uid('p3'), 1, 0.09, et('2030-10-20 11:00'));
select ck('a 9-cent commission earns nothing and writes no ledger line', (alloc(o('tiny'))).buyer_founder_cents || '/' || lines(o('tiny')), '0/0');
-- no commission, retail, giveaway, unpaid
select sale('zero', uid('b7'), uid('p3'), 50, 0, et('2030-10-20 12:00'));
select ck('a sale with no commission is listed with a zero share and no ledger line', (alloc(o('zero'))).buyer_founder_cents || '/' || lines(o('zero')), '0/0');
insert into listings (id, seller_id, title, channel) values ('00000000-0000-0000-0000-00000000aa01', uid('p4'), 'PB Hub item', 'pb_store');
select sale('retail', uid('b7'), uid('p4'), 50, 2.50, et('2030-10-20 12:30'), '00000000-0000-0000-0000-00000000aa01');
select ck('a PB Hub sale is listed as not eligible and earns nothing', (alloc(o('retail'))).channel_eligible || '/' || (alloc(o('retail'))).ineligible_reason || '/' || lines(o('retail')), 'false/retail_division/0');
select sale('give', uid('b7'), uid('p3'), 50, 2.50, et('2030-10-20 12:40'));
insert into t_o values ('give2', gen_random_uuid());
insert into orders (id, buyer_id, seller_id, title, amount, commission_amount, payment_status, paid_at, is_giveaway, ship_name, ship_address, ship_city, ship_zip) values (o('give2'), uid('b7'), uid('p3'), 'Prize', 0, 1.00, 'paid', et('2030-10-20 12:45'), true, 'T', '1 T St', 'T', '10001');
select ck('a giveaway earns nothing', (alloc(o('give2'))).ineligible_reason || '/' || lines(o('give2')), 'giveaway/0');
insert into t_o values ('unpaid', gen_random_uuid());
insert into orders (id, buyer_id, seller_id, title, amount, commission_amount, payment_status, ship_name, ship_address, ship_city, ship_zip) values (o('unpaid'), uid('b7'), uid('p3'), 'Unpaid', 50, 2.50, 'awaiting_payment', 'T', '1 T St', 'T', '10001');
select ck('an unpaid order records nothing', (select count(*) from founder_sale_allocations where order_id = o('unpaid')) || '/' || founder_record_sale(o('unpaid')), '0/not_paid');
select ck('a sale between two members nobody referred records nothing', (select count(*) from founder_sale_allocations where order_id = mk_order(uid('p5'), uid('p6'), 100, 5, et('2030-10-20 13:00'))), 0::bigint);
-- repeated payment events
select founder_record_sale(o('s1')); select founder_record_sale(o('s1')); update orders set payment_status = 'paid' where id = o('s1');
select ck('repeating the payment event three times adds nothing', lines(o('s1')) || '/' || bal(fno(1), 'pending'), '1/50');
-- local pickup: handed over = delivered
select sale('pickup', uid('p1'), uid('s1'), 40, 2.00, et('2030-10-20 14:00'));
insert into order_pickup_handoffs (order_id, picked_up_at) values (o('pickup'), et('2030-10-21 15:00')); select founder_record_sale(o('pickup'));
select ck('a local pickup sale earns and counts as delivered at handover', (alloc(o('pickup'))).seller_founder_cents || '/' || ((alloc(o('pickup'))).delivered_at = et('2030-10-21 15:00')), '20/true');

-- ===== a founder who cannot earn: the share goes to company savings, never to the other founder =====
select mk_ref('s5', fno(5), et('2030-10-16 12:00')); select mk_ref('b5', fno(505), et('2030-10-16 12:00'));
select founder_set_status(fno(5), 'suspended', et('2030-10-21 00:00'), 'rehearsal: paused', null, null);
select sale('i5a', uid('p7'), uid('s5'), 100, 5.00, et('2030-10-20 23:59:59'));
select ck('a sale one second before the pause still earns', (alloc(o('i5a'))).seller_founder_cents || '/' || (alloc(o('i5a'))).seller_state, '50/eligible');
select sale('i5b', uid('p7'), uid('s5'), 100, 5.00, et('2030-10-21 00:00:00'));
select ck('a sale at the pause moment goes to company savings with the reason', (alloc(o('i5b'))).seller_founder_cents || '/' || (alloc(o('i5b'))).seller_company_cents || '/' || (alloc(o('i5b'))).seller_state, '0/50/founder_ineligible');
select ck('the exact cutoff is recorded on the founder', (select ineligible_since from founders where user_id = fno(5)), et('2030-10-21 00:00'));
select sale('i5c', uid('b5'), uid('s5'), 100, 5.00, et('2030-10-22 10:00'));
select ck('with a paused founder on one side the other founder still gets only half (12), not the paused share', (alloc(o('i5c'))).buyer_founder_cents || '/' || (alloc(o('i5c'))).seller_company_cents, '12/25');
select ck('company savings name the original founder and the reason', csrc(fno(5), 'founder_ineligible'), 75::bigint);
select ck('money earned before the pause is untouched', bal(fno(5), 'pending'), 50::bigint);

-- ===== 120 days without a purchase: permanent expiry at the exact cutoff =====
select mk_ref('b6', fno(105), et('2030-10-16 12:00'));
select sale('e6a', uid('b6'), uid('p8'), 100, 5.00, et('2030-10-20 10:00'));
select sale('e6b', uid('b6'), uid('p8'), 100, 5.00, et('2030-10-20 10:00') + interval '120 days' - interval '1 second');
select ck('a purchase one second before 120 days still earns and restarts the clock', (alloc(o('e6b'))).buyer_founder_cents || '/' || (alloc(o('e6b'))).buyer_state, '37/eligible');
select sale('e6c', uid('b6'), uid('p8'), 100, 5.00, (alloc(o('e6b'))).paid_at + interval '120 days');
select ck('a purchase at exactly 120 days is expired: the share goes to company savings', (alloc(o('e6c'))).buyer_founder_cents || '/' || (alloc(o('e6c'))).buyer_company_cents || '/' || (alloc(o('e6c'))).buyer_state, '0/37/expired_referral');
select ck('the expiry is stamped at its exact cutoff', (select buyer_expired_at from founder_referrals where referred_user_id = uid('b6')), (alloc(o('e6b'))).paid_at + interval '120 days');
select sale('e6d', uid('b6'), uid('p8'), 100, 5.00, (alloc(o('e6c'))).paid_at + interval '1 day');
select ck('buying again afterwards does not bring the earnings back', (alloc(o('e6d'))).buyer_state, 'expired_referral');
select ck('a code cannot reclaim an expired referral', founder_attribute(uid('b6'), code(105), keys('b6'), '{}', (alloc(o('e6d'))).paid_at)->>'reason', 'already_attributed');
select refused('an expiry cannot be undone', 'postgres', format('update public.founder_referrals set buyer_expired_at = null where referred_user_id = %L', uid('b6')));
select ck('the history link is kept and earlier earnings are unchanged', (select founder_id from founder_referrals where referred_user_id = uid('b6')) || '/' || bal(fno(105), 'pending'), fno(105) || '/74');
select ck('company savings record the expired referral under its founder', csrc(fno(105), 'referral_expired'), 74::bigint);
select mk_ref('b6n', fno(106), et('2030-10-16 12:00'));
select sale('e6n', uid('b6n'), uid('p8'), 100, 5.00, et('2030-10-16 12:00') + interval '120 days');
select ck('a referral with no purchase for 120 days from attribution is expired on its first purchase', (alloc(o('e6n'))).buyer_state, 'expired_referral');
select mk_ref('bs6', fno(107), et('2030-10-16 12:00'));
select sale('e6s1', uid('bs6'), uid('p8'), 100, 5.00, et('2030-10-16 12:00') + interval '130 days');
select sale('e6s2', uid('p8'), uid('bs6'), 100, 5.00, et('2030-10-16 12:00') + interval '100 days');
select ck('purchases and sales are tracked separately: the buying side expired, the selling side still earns', (alloc(o('e6s1'))).buyer_state || '/' || (alloc(o('e6s2'))).seller_state, 'expired_referral/eligible');

-- ===== $500 monthly limit, Eastern calendar month, no rollover =====
select mk_ref('s8', fno(6), et('2030-10-16 12:00'));
select sale('c1', uid('p9'), uid('s8'), 99980, 4999.00, et('2030-10-25 10:00'));
select ck('a large sale earns $499.90', (alloc(o('c1'))).seller_founder_cents, 49990::bigint);
select sale('c2', uid('p9'), uid('s8'), 100, 5.00, et('2030-10-25 11:00'));
select ck('crossing the limit: 10 cents earned, 40 cents to company savings', (alloc(o('c2'))).seller_founder_cents || '/' || (alloc(o('c2'))).seller_company_cents, '10/40');
select sale('c3', uid('p9'), uid('s8'), 100, 5.00, et('2030-10-31 23:59:59'));
select ck('the last second of October (Eastern) is still October: fully over the limit', (alloc(o('c3'))).seller_founder_cents || '/' || (alloc(o('c3'))).seller_company_cents || '/' || (alloc(o('c3'))).month, '0/50/2030-10-01');
select sale('c4', uid('p9'), uid('s8'), 100, 5.00, et('2030-11-01 00:00:00'));
select ck('midnight Eastern on November 1 is a new month: the full 50 cents is earned', (alloc(o('c4'))).seller_founder_cents || '/' || (alloc(o('c4'))).month, '50/2030-11-01');
select ck('October earnings are exactly $500 and nothing rolled over', founder_month_earned(fno(6), '2030-10-01') || '/' || founder_month_earned(fno(6), '2030-11-01'), '50000/50');
select ck('over-limit amounts are held as company savings under that founder', csrc(fno(6), 'over_cap'), 90::bigint);
-- a refund under the limit does not re-grant what was over it
update orders set refunded_amount = 49990 where id = o('c1');
select ck('half of the big sale refunded: the founder share halves', (alloc(o('c1'))).seller_founder_cents, 24995::bigint);
select ck('amounts that were over the limit stay in company savings', (alloc(o('c2'))).seller_founder_cents || '/' || (alloc(o('c3'))).seller_company_cents, '10/50');

-- ===== refunds, adjustments and the 30-day release =====
select mk_ref('s9', fno(7), et('2030-10-16 12:00'));
select sale('r1', uid('p10'), uid('s9'), 200, 10.00, et('2030-10-20 10:00'));
select ck('a $10.00 commission earns a Diamond founder $1.00', bal(fno(7), 'pending'), 100::bigint);
update orders set refunded_amount = 50 where id = o('r1');
select ck('a 25% refund lowers the commission to $7.50 and the share to 75 cents', (alloc(o('r1'))).final_commission_cents || '/' || bal(fno(7), 'pending'), '750/75');
select ck('the reduction is a new ledger line, not an edit', (select string_agg(kind || ':' || amount_cents, ',' order by seq) from founder_ledger where order_id = o('r1')), 'accrual:100,reversal:25');
select ck('nothing is released before delivery', founder_release_due(et('2031-06-01 00:00')) >= 0 and bal(fno(7), 'available') = 0, true);
update orders set delivered_at = et('2030-10-22 10:00') where id = o('r1');
select ck('delivery starts the hold: release is 30 days after the later of delivery and reconciliation', (alloc(o('r1'))).release_at, et('2030-10-22 10:00') + interval '30 days');
select founder_release_due(et('2030-10-22 10:00') + interval '30 days' - interval '1 second');
select ck('one second before the hold ends it is still pending', bal(fno(7), 'pending') || '/' || bal(fno(7), 'available'), '75/0');
select founder_release_due(et('2030-10-22 10:00') + interval '30 days');
select ck('at 30 days it becomes available', bal(fno(7), 'pending') || '/' || bal(fno(7), 'available'), '0/75');
select founder_release_due(et('2030-10-22 10:00') + interval '31 days');
select ck('releasing again adds nothing', bal(fno(7), 'available'), 75::bigint);
update orders set payment_status = 'refunded', refunded_amount = 200 where id = o('r1');
select ck('a full refund after release reverses the available amount', bal(fno(7), 'available') || '/' || (alloc(o('r1'))).state, '0/reversed');
-- commission handed back to the seller for the order
select sale('r4', uid('p10'), uid('s9'), 200, 10.00, et('2030-10-20 11:00'));
insert into seller_commission_adjustments (seller_id, order_id, adjustment_type, amount_cents, reason) values (uid('s9'), o('r4'), 'manual_credit', 300, 'rehearsal credit');
select ck('a $3.00 commission credit to the seller lowers the share to 70 cents', (alloc(o('r4'))).seller_founder_cents, 70::bigint);
-- weekly VIP credit, spread over the week's orders, picked up by the daily pass
select sale('r3', uid('p10'), uid('s9'), 200, 10.00, et('2030-10-20 12:00'));
insert into t_o values ('r3other', mk_order(uid('p11'), uid('s9'), 200, 10.00, et('2030-10-20 12:30')));
insert into seller_commission_allocations (order_id, seller_id, week_start, sale_cents, prior_sales_cents, commission_cents, status) values (o('r3'), uid('s9'), et('2030-10-14 00:00'), 20000, 0, 1000, 'confirmed'), (o('r3other'), uid('s9'), et('2030-10-14 00:00'), 20000, 20000, 1000, 'confirmed');
insert into seller_weekly_vip_reviews (id, seller_id, week_start, week_end, review_deadline, status) values ('00000000-0000-0000-0000-00000000bb01', uid('s9'), et('2030-10-14 00:00'), et('2030-10-21 00:00'), et('2030-11-04 00:00'), 'approved');
insert into seller_commission_adjustments (seller_id, review_id, adjustment_type, amount_cents, reason) values (uid('s9'), '00000000-0000-0000-0000-00000000bb01', 'vip_credit', 400, 'weekly VIP rebate');
select ck('the daily pass runs and the books agree', (founder_daily_reconcile(et('2030-10-23 00:00'))#>>'{integrity,balanced}'), 'true');
select ck('it found the weekly VIP credit: this order''s half ($2.00) lowers the share to 80 cents', (alloc(o('r3'))).seller_founder_cents, 80::bigint);
-- holds
select mk_ref('s10', fno(8), et('2030-10-16 12:00'));
select sale('h1', uid('p12'), uid('s10'), 200, 10.00, et('2030-10-20 10:00'));
insert into disputes (id, order_id, reporter_id, reporter_username, reason, description, status) values ('00000000-0000-0000-0000-00000000cc01', o('h1'), uid('p12'), 'p12', 'not_received', 'rehearsal', 'open');
update orders set delivered_at = et('2030-10-22 10:00') where id = o('h1');
select ck('an open dispute stops reconciliation, so there is no release date', (alloc(o('h1'))).release_at is null, true);
update disputes set status = 'resolved', closed_at = et('2030-11-10 10:00') where id = '00000000-0000-0000-0000-00000000cc01';
select founder_reconcile_sale(o('h1'), et('2030-11-10 10:00'));
select ck('once the dispute closes the 30 days run from that later moment', (alloc(o('h1'))).release_at, et('2030-11-10 10:00') + interval '30 days');
select ck('placing a founder under review needs the Owner', founder_owner_action(uid('owner'), fno(8), 'fraud_hold', 'rehearsal review of referrals', et('2030-11-11 10:00'))->>'ok', 'true');
select refused('an administrator cannot place a hold', 'postgres', format($$select public.founder_owner_action(%L, %L, 'fraud_hold', 'rehearsal review', now())$$, uid('admin'), fno(8)));
select founder_release_due(et('2030-12-20 10:00'));
select ck('nothing is released to a founder under review', bal(fno(8), 'pending') || '/' || bal(fno(8), 'available'), '100/0');
select sale('h2', uid('p12'), uid('s10'), 200, 10.00, et('2030-11-12 10:00'));
select ck('earnings still accrue during a review (nothing is forfeited before a decision)', bal(fno(8), 'pending'), 200::bigint);
select founder_owner_action(uid('owner'), fno(8), 'clear_hold', 'rehearsal: nothing found', et('2030-12-21 10:00')); select founder_release_due(et('2030-12-21 10:00'));
select ck('when the review is cleared the held amount is released', bal(fno(8), 'available') || '/' || (select financial_status from founders where user_id = fno(8)), '100/active');

-- ===== withdrawals (simulated; payouts stay off) =====
select mk_ref('s11', fno(9), et('2030-10-16 12:00'));
select sale('w1', uid('p13'), uid('s11'), 6000, 300.00, et('2030-10-20 10:00')); update orders set delivered_at = et('2030-10-21 10:00') where id = o('w1');
select founder_release_due(et('2030-11-21 10:00'));
select ck('a $300.00 commission earns $30.00, available after the hold', bal(fno(9), 'available'), 3000::bigint);
select ck('a real withdrawal is refused while payouts are off', founder_request_withdrawal(fno(9), 3000, 'w-real')->>'reason', 'payouts_off');
select ck('a withdrawal needs identity, tax and payout verification', founder_request_withdrawal(fno(9), 3000, 'w-sim-0', true)->>'reason', 'verification_required');
update founders set identity_verified_at = et('2030-11-01 00:00'), tax_status = 'verified', payout_verified_at = et('2030-11-01 00:00') where user_id in (fno(9), fno(10));
select ck('under $25.00 is refused', founder_request_withdrawal(fno(9), 2499, 'w-sim-1', true)->>'reason', 'below_minimum');
select ck('more than is available is refused', founder_request_withdrawal(fno(9), 3001, 'w-sim-2', true)->>'reason', 'insufficient');
select ck('exactly $25.00 is accepted', founder_request_withdrawal(fno(9), 2500, 'w-sim-3', true)->>'ok', 'true');
select ck('repeating the same request does not withdraw twice', (founder_request_withdrawal(fno(9), 2500, 'w-sim-3', true)->>'repeat') || '/' || bal(fno(9), 'processing') || '/' || bal(fno(9), 'available'), 'true/2500/500');
select ck('"paid" needs a provider confirmation', founder_settle_withdrawal((select id from founder_withdrawals where idem_key = 'w-sim-3'), 'paid', null, uid('owner'))->>'reason', 'provider_confirmation_required');
select founder_settle_withdrawal((select id from founder_withdrawals where idem_key = 'w-sim-3'), 'failed', null, uid('owner'));
select ck('a failed payout returns to available', bal(fno(9), 'processing') || '/' || bal(fno(9), 'available'), '0/3000');
select founder_request_withdrawal(fno(9), 3000, 'w-sim-4', true); select founder_settle_withdrawal((select id from founder_withdrawals where idem_key = 'w-sim-4'), 'paid', 'SIMULATED-0001', uid('owner'));
select founder_settle_withdrawal((select id from founder_withdrawals where idem_key = 'w-sim-4'), 'paid', 'SIMULATED-0001', uid('owner'));
select ck('a confirmed payout moves to paid once, even when confirmed twice', bal(fno(9), 'paid') || '/' || bal(fno(9), 'available') || '/' || (select simulated from founder_withdrawals where idem_key = 'w-sim-4'), '3000/0/true');
-- chargeback after payout: the founder owes it, later earnings repay it
update orders set payment_status = 'refunded', refunded_amount = 6000 where id = o('w1');
select ck('a chargeback after payout leaves the founder owing $30.00', bal(fno(9), 'available') || '/' || (founder_company_position()->>'founders_owe_cents'), '-3000/3000');
select sale('w2', uid('p13'), uid('s11'), 1000, 50.00, et('2030-11-22 10:00')); update orders set delivered_at = et('2030-11-23 10:00') where id = o('w2');
select founder_release_due(et('2030-12-24 10:00'));
select ck('the next $5.00 earned repays part of it; nothing can be withdrawn', bal(fno(9), 'available') || '/' || (founder_request_withdrawal(fno(9), 2500, 'w-sim-5', true)->>'reason'), '-2500/insufficient');
select ck('the reversal never became company savings', csrc(fno(9), null), 0::bigint);
-- final payout under $25 after financial participation ended
select mk_ref('s12', fno(10), et('2030-10-16 12:00'));
select sale('w3', uid('p14'), uid('s12'), 200, 10.00, et('2030-10-20 10:00')); update orders set delivered_at = et('2030-10-21 10:00') where id = o('w3');
select founder_release_due(et('2030-11-21 10:00'));
select ck('$1.00 available cannot be withdrawn while active', founder_request_withdrawal(fno(10), 100, 'w-fin-0', true)->>'reason', 'below_minimum');
select founder_set_status(fno(10), 'terminated', et('2030-11-22 00:00'), 'rehearsal: ended', null, null);
select ck('after participation ends, part of a small balance is still refused', founder_request_withdrawal(fno(10), 60, 'w-fin-1', true)->>'reason', 'below_minimum');
select ck('the whole remaining $1.00 is paid as the final payout', (founder_request_withdrawal(fno(10), 100, 'w-fin-2', true)->>'final_payout'), 'true');

-- ===== fraud: a voided referral never earned; nothing is turned into company savings =====
select mk_ref('b13', fno(108), et('2030-10-16 12:00')); select mk_ref('s13', fno(508), et('2030-10-16 12:00'));
select sale('f1', uid('b13'), uid('s13'), 100, 5.00, et('2030-10-20 10:00'));
select ck('before: Gold buyer side 18, Silver seller side 12', bal(fno(108), 'pending') || '/' || bal(fno(508), 'pending'), '18/12');
select refused('an administrator cannot void a referral', 'postgres', format($$select public.founder_void_referral(%L, 'void_fraud', %L, 'rehearsal fraud')$$, uid('b13'), uid('admin')));
select ck('the Owner voids the fraudulent referral', founder_void_referral(uid('b13'), 'void_fraud', uid('owner'), 'rehearsal: fake buyer account', et('2030-10-25 10:00')), 1);
select ck('its founder''s share is reversed, none goes to company savings, and the genuine founder now has the only valid side (25)', bal(fno(108), 'pending') || '/' || csrc(fno(108), null) || '/' || bal(fno(508), 'pending'), '0/0/25');
select sale('f2', uid('b13'), uid('p15'), 100, 5.00, et('2030-10-26 10:00'));
select ck('later sales of a voided referral earn nothing for anyone', (alloc(o('f2'))).buyer_state || '/' || lines(o('f2')), 'excluded_void/0');
-- a sale where the founder is related to the other party
select mk_ref('b14', fno(14), et('2030-10-16 12:00'));
select sale('rel', uid('b14'), fno(14), 100, 5.00, et('2030-10-20 10:00'));
select ck('a founder never earns on a sale they took part in', (alloc(o('rel'))).buyer_state || '/' || lines(o('rel')), 'excluded_related/0');
select sale('rel2', uid('b1'), uid('a_linked'), 100, 5.00, et('2030-10-20 10:00'));
select ck('nor on a sale with an account confirmed as theirs', (alloc(o('rel2'))).buyer_state || '/' || lines(o('rel2')), 'excluded_related/0');

-- ===== orders are never affected =====
alter function public.founder_record_sale(uuid, timestamp with time zone) rename to founder_record_sale_real;
select sale('nohook', uid('b2'), uid('p2'), 100, 5.00, et('2030-10-27 10:00'));
alter function public.founder_record_sale_real(uuid, timestamp with time zone) rename to founder_record_sale;
select ck('if the founder step fails, the order is still saved exactly as sent', (select payment_status || '/' || commission_amount from orders where id = o('nohook')), 'paid/5.00');
select ck('recording it later works', founder_record_sale(o('nohook')), 'recorded');
select ck('and gives the same result as on time', (alloc(o('nohook'))).buyer_founder_cents, 37::bigint);
