\set s1 '00000000-0000-0000-0000-0000000000a1'
\set s2 '00000000-0000-0000-0000-0000000000a3'
\set admin '00000000-0000-0000-0000-0000000000a2'
\set owner '00000000-0000-0000-0000-0000000000c1'
-- The start: orders paid from one day ago count; order 501 (two days ago) is the seller's existing balance.
update public.seller_postage_settings set effective_from = now() - interval '1 day';
select t('collection starts on with a 72-hour dispute time', 'postgres', $$select enabled::text || '/' || dispute_hours || '/' || environment from seller_postage_settings$$, 'true/72/production');
select t('installing twice keeps one settings row', 'postgres', $$select count(*)::text from seller_postage_settings$$, '1');
select t('a visitor cannot read postage charges', 'anon', $$select count(*)::text from seller_postage_charges$$, 'ERROR: permission denied%');
select t('a seller cannot record a charge from a browser', :'s1', $$select seller_postage_charge(oid(502), 'production', 'free_shipping', 78, 0, 0, 78, 'x', 'browser attempt')::text$$, 'ERROR: permission denied%');
select t('a seller cannot run collection from a browser', :'s1', $$select seller_postage_collect('00000000-0000-0000-0000-0000000000a3', 'x')::text$$, 'ERROR: permission denied%');
select t('a seller cannot decide a charge from a browser', :'s1', $$select decide_seller_postage('00000000-0000-0000-0000-0000000000a1', gen_random_uuid(), 0, 'browser attempt')::text$$, 'ERROR: permission denied%');
select t('the server cannot write a charge directly', null, $$insert into seller_postage_charges (seller_id, order_id, environment, reason, postage_cents, buyer_paid_cents, original_cents, amount_cents, reference, explanation, dispute_until) values ('00000000-0000-0000-0000-0000000000a1', oid(502), 'production', 'free_shipping', 78, 0, 78, 78, 'direct', 'direct write', now()) returning 'added'$$, 'ERROR: permission denied%');
select t('an order paid before the start is never charged', null, $$select seller_postage_charge(oid(501), 'production', 'free_shipping', 78, 0, 0, 78, 'easypost:old', 'Free shipping offered by the seller.') ->> 'reason'$$, 'before_start');
select t('a company retail order has no seller to charge', null, $$select seller_postage_charge(oid(505), 'production', 'free_shipping', 78, 0, 0, 78, 'easypost:retail', 'Free shipping offered by the seller.') ->> 'reason'$$, 'no_seller');
select t('an unpaid order is never charged', null, $$select seller_postage_charge(oid(506), 'production', 'free_shipping', 78, 0, 0, 78, 'easypost:unpaid', 'Free shipping offered by the seller.') ->> 'reason'$$, 'not_paid');
select t('more than the postage the buyer did not pay is refused', null, $$select seller_postage_charge(oid(502), 'production', 'packaging_information', 127, 80, 0, 48, 'easypost:over', 'Stiff envelope not stated.')::text$$, 'ERROR: A seller is never charged more than the postage the buyer did not pay.');
select t('an unknown reason is refused', null, $$select seller_postage_charge(oid(502), 'production', 'penalty', 78, 0, 0, 78, 'easypost:bad', 'Not a postage reason.')::text$$, 'ERROR: Unknown postage reason.');
select t('refused attempts recorded nothing', 'postgres', $$select count(*)::text from seller_postage_charges$$, '0');
select t('free shipping postage is recorded for the seller', null, $$select seller_postage_charge(oid(502), 'production', 'free_shipping', 78, 0, 0, 78, 'easypost:shp_a', 'Free shipping offered by the seller.') ->> 'recorded'$$, 'true');
select t('the same postage again is not charged twice', null, $$select seller_postage_charge(oid(502), 'production', 'free_shipping', 78, 0, 0, 78, 'easypost:shp_a', 'Free shipping offered by the seller.') ->> 'reason'$$, 'already');
select t('one charge line exists', 'postgres', $$select count(*)::text || '/' || sum(amount_cents) from seller_postage_charges$$, '1/78');
select t('the seller reads their own charge', :'s1', $$select count(*)::text from seller_postage_charges$$, '1');
select t('another seller reads none of it', :'s2', $$select count(*)::text from seller_postage_charges$$, '0');
select t('an Admin reads it', :'admin', $$select count(*)::text from seller_postage_charges$$, '1');
select t('the seller was told', 'postgres', $$select count(*)::text from notifications where user_id = '00000000-0000-0000-0000-0000000000a1' and body like '%postage%'$$, '1');
-- Only the old balance is available: nothing may be taken from it.
select t('an existing balance is never used', null, $$select seller_postage_collect('00000000-0000-0000-0000-0000000000a1', 'k1') ->> 'kept_cents'$$, '0');
select t('the existing balance is intact', 'postgres', $$select avail('00000000-0000-0000-0000-0000000000a1')$$, '1000');
select deliver(502);
select t('once the order''s own earnings are released the postage is kept', null, $$select seller_postage_collect('00000000-0000-0000-0000-0000000000a1', 'k2') ->> 'kept_cents'$$, '78');
select t('it came out of that order only', 'postgres', $$select paid_on(502) || ' ' || paid_on(501)$$, '78/false 0/false');
select t('withdrawable earnings fell by exactly that amount', 'postgres', $$select avail('00000000-0000-0000-0000-0000000000a1')$$, '1422');
select t('running collection again keeps nothing more', null, $$select seller_postage_collect('00000000-0000-0000-0000-0000000000a1', 'k3') ->> 'kept_cents'$$, '0');
select t('the same reference again keeps nothing more', null, $$select seller_postage_collect('00000000-0000-0000-0000-0000000000a1', 'k2') ->> 'kept_cents'$$, '0');
select t('one payout record line, itemized', 'postgres', $$select count(*)::text || '/' || sum(amount_cents) || '/' || min(event) from payout_ledger_events where reason = 'seller_postage_kept'$$, '1/78/payout_allocated');
select t('another seller''s earnings are untouched', 'postgres', $$select paid_on(601) || ' ' || avail('00000000-0000-0000-0000-0000000000a3')$$, '0/false 2000');
-- Not enough earnings on the order: the rest waits for later earnings, never earlier ones.
select t('a stiff envelope the listing did not state is recorded', null, $$select seller_postage_charge(oid(503), 'production', 'packaging_information', 127, 80, 0, 47, 'easypost:shp_b', 'The envelope was stiff but the listing did not say so.') ->> 'recorded'$$, 'true');
select deliver(503);
select t('only what the order earned is kept', null, $$select seller_postage_collect('00000000-0000-0000-0000-0000000000a1', 'k4') ->> 'kept_cents'$$, '30');
select t('the rest stays owed and earlier orders are not used', 'postgres', $$select (select amount_cents - applied_cents from seller_postage_charges where reference = 'easypost:shp_b')::text || ' ' || paid_on(502) || ' ' || paid_on(501)$$, '17 78/false 0/false');
select mk(504, '00000000-0000-0000-0000-0000000000a1', 800, '0 seconds', true);
select t('the rest is kept from the seller''s next earnings', null, $$select seller_postage_collect('00000000-0000-0000-0000-0000000000a1', 'k5') ->> 'kept_cents'$$, '17');
select t('that order shows it', 'postgres', $$select paid_on(504)$$, '17/false');
-- Earnings promised to a withdrawal in progress are never used.
select mk(507, '00000000-0000-0000-0000-0000000000a1', 40, '0 seconds', false);
select t('a third charge is recorded', null, $$select seller_postage_charge(oid(507), 'production', 'shipping_promotion', 78, 40, 38, 38, 'easypost:shp_c', 'The seller''s own shipping promotion lowered what the buyer paid.') ->> 'recorded'$$, 'true');
select deliver(507);
insert into public.payout_requests (user_id, amount_cents, status) values (:'s1', (select avail(:'s1'))::integer, 'requested');
select t('earnings promised to a withdrawal in progress are not used', null, $$select seller_postage_collect('00000000-0000-0000-0000-0000000000a1', 'k6') ->> 'kept_cents'$$, '0');
update public.payout_requests set status = 'failed' where user_id = :'s1';
select t('after the withdrawal ends the order''s earnings are kept', null, $$select seller_postage_collect('00000000-0000-0000-0000-0000000000a1', 'k7') ->> 'kept_cents'$$, '38');
-- Dispute
select t('another seller cannot dispute it', :'s2', $$select dispute_seller_postage((select id from seller_postage_charges where reference = 'easypost:shp_c'), 'This is not my charge at all.')::text$$, 'ERROR: Postage charge not found.');
select t('a dispute needs an explanation', :'s1', $$select dispute_seller_postage((select id from seller_postage_charges where reference = 'easypost:shp_c'), 'no')::text$$, 'ERROR: Please explain the dispute in 10 to 1000 characters.');
select t('the seller disputes inside the dispute time', :'s1', $$select coalesce(dispute_seller_postage((select id from seller_postage_charges where reference = 'easypost:shp_c'), 'My promotion had ended before this order was paid.')::text, 'done')$$, '%');
select t('the charge is under review and the amount stays kept, not final', 'postgres', $$select state || '/' || applied_cents from seller_postage_charges where reference = 'easypost:shp_c'$$, 'disputed/38');
select t('a disputed charge cannot be disputed again', :'s1', $$select dispute_seller_postage((select id from seller_postage_charges where reference = 'easypost:shp_c'), 'Disputing the same charge a second time.')::text$$, 'ERROR: This postage charge cannot be disputed here.');
select t('a seller without a staff role cannot decide', null, $$select decide_seller_postage('00000000-0000-0000-0000-0000000000a3', (select id from seller_postage_charges where reference = 'easypost:shp_c'), 0, 'seller deciding')::text$$, 'ERROR: Only the Owner or an Admin can decide a postage charge.');
select t('a review cannot raise the amount', null, $$select decide_seller_postage('00000000-0000-0000-0000-0000000000a2', (select id from seller_postage_charges where reference = 'easypost:shp_c'), 39, 'raise attempt')::text$$, 'ERROR: The reviewed amount must be between zero and the amount charged.');
select t('an Admin lowers it to 10 cents and the rest goes back', null, $$select decide_seller_postage('00000000-0000-0000-0000-0000000000a2', (select id from seller_postage_charges where reference = 'easypost:shp_c'), 10, 'Promotion had partly ended.') ->> 'returned_cents'$$, '28');
select t('the order holds only the reviewed amount', 'postgres', $$select paid_on(507) || ' ' || (select state || '/' || amount_cents || '/' || applied_cents from seller_postage_charges where reference = 'easypost:shp_c')$$, '10/false open/10/10');
select t('the return is on the payout record once', 'postgres', $$select count(*)::text || '/' || sum(amount_cents) from payout_ledger_events where reason = 'seller_postage_returned'$$, '1/28');
-- A disputed charge keeps nothing more
select mk(508, '00000000-0000-0000-0000-0000000000a1', 20, '0 seconds', false);
select t('a fourth charge is recorded', null, $$select seller_postage_charge(oid(508), 'production', 'free_shipping', 78, 0, 0, 78, 'easypost:shp_d', 'Free shipping offered by the seller.') ->> 'recorded'$$, 'true');
select deliver(508);
select t('what the order earned is kept', null, $$select seller_postage_collect('00000000-0000-0000-0000-0000000000a1', 'k8') ->> 'kept_cents'$$, '20');
select t('the seller disputes it', :'s1', $$select coalesce(dispute_seller_postage((select id from seller_postage_charges where reference = 'easypost:shp_d'), 'The listing never offered free shipping.')::text, 'done')$$, '%');
select mk(509, '00000000-0000-0000-0000-0000000000a1', 900, '0 seconds', true);
select t('nothing more is kept while it is disputed', null, $$select seller_postage_collect('00000000-0000-0000-0000-0000000000a1', 'k9') ->> 'kept_cents'$$, '0');
select t('the Owner cancels it and everything kept goes back', null, $$select decide_seller_postage('00000000-0000-0000-0000-0000000000c1', (select id from seller_postage_charges where reference = 'easypost:shp_d'), 0, 'Listing confirmed paid shipping.') ->> 'returned_cents'$$, '20');
select t('the order''s earnings are whole again', 'postgres', $$select paid_on(508) || ' ' || (select state || '/' || applied_cents from seller_postage_charges where reference = 'easypost:shp_d')$$, '0/false cancelled/0');
select t('a cancelled charge cannot be decided again', null, $$select decide_seller_postage('00000000-0000-0000-0000-0000000000c1', (select id from seller_postage_charges where reference = 'easypost:shp_d'), 0, 'again')::text$$, 'ERROR: This postage charge was already cancelled.');
-- After the dispute time
select t('a fifth charge is recorded', null, $$select seller_postage_charge(oid(509), 'production', 'free_shipping', 78, 0, 0, 78, 'easypost:shp_e', 'Free shipping offered by the seller.') ->> 'recorded'$$, 'true');
update public.seller_postage_charges set dispute_until = now() - interval '1 minute' where reference = 'easypost:shp_e';
select t('a dispute after the dispute time is refused', :'s1', $$select dispute_seller_postage((select id from seller_postage_charges where reference = 'easypost:shp_e'), 'Too late but trying anyway here.')::text$$, 'ERROR: The time to dispute this postage charge has ended; contact support.');
select t('it is kept from the order', null, $$select seller_postage_collect('00000000-0000-0000-0000-0000000000a1', 'k10') ->> 'kept_cents'$$, '78');
-- The carrier refunds the postage
select t('a refunded postage clears the charge and gives the money back', null, $$select seller_postage_refunded(oid(509), 'easypost:shp_e', null) ->> 'returned_cents'$$, '78');
select t('the same refund notice again changes nothing', null, $$select seller_postage_refunded(oid(509), 'easypost:shp_e', null) ->> 'already'$$, 'true');
select t('that order''s earnings are whole again', 'postgres', $$select paid_on(509) || ' ' || (select state || '/' || amount_cents || '/' || applied_cents from seller_postage_charges where reference = 'easypost:shp_e')$$, '0/false cancelled/0/0');
select t('a refund for postage that was never charged changes nothing', null, $$select seller_postage_refunded(oid(601), 'easypost:none', null) ->> 'changed'$$, 'false');
-- The order is refunded to the buyer after the postage was kept, then the postage is refunded
select mk(510, '00000000-0000-0000-0000-0000000000a1', 300, '0 seconds', true);
select t('a sixth charge is recorded', null, $$select seller_postage_charge(oid(510), 'production', 'free_shipping', 78, 0, 0, 78, 'easypost:shp_f', 'Free shipping offered by the seller.') ->> 'recorded'$$, 'true');
select t('it is kept', null, $$select seller_postage_collect('00000000-0000-0000-0000-0000000000a1', 'k11') ->> 'kept_cents'$$, '78');
select t_seed($s$update public.orders set refunded_amount = amount, payment_status = 'refunded' where id = '00000000-0000-0000-0000-000000000510'$s$);
select t('a return that cannot be placed on a refunded order is sent for review, not lost', null, $$select seller_postage_refunded(oid(510), 'easypost:shp_f', null) ->> 'returned_cents'$$, '0');
select t('it is recorded as due back and the Owner is alerted', 'postgres', $$select (select return_due_cents::text from seller_postage_charges where reference = 'easypost:shp_f') || '/' || (select count(*) from financial_integrity_alerts where kind = 'seller_postage_return_due')$$, '78/1');
-- Test postage is recorded and never collected here
select mk(511, '00000000-0000-0000-0000-0000000000a1', 300, '0 seconds', true);
select t('test postage is recorded', null, $$select seller_postage_charge(oid(511), 'test', 'free_shipping', 78, 0, 0, 78, 'easypost:shp_test', 'Free shipping offered by the seller.') ->> 'recorded'$$, 'true');
select t('test postage is never collected from real earnings', null, $$select seller_postage_collect('00000000-0000-0000-0000-0000000000a1', 'k12') ->> 'kept_cents'$$, '0');
-- Held orders are not used
select mk(512, '00000000-0000-0000-0000-0000000000a1', 300, '0 seconds', true);
select t_seed($s$update public.orders set payout_held = true where id = '00000000-0000-0000-0000-000000000512'$s$);
select t('a seventh charge is recorded', null, $$select seller_postage_charge(oid(512), 'production', 'free_shipping', 78, 0, 0, 78, 'easypost:shp_g', 'Free shipping offered by the seller.') ->> 'recorded'$$, 'true');
select t('earnings on hold are not used', null, $$select seller_postage_collect('00000000-0000-0000-0000-0000000000a1', 'k13') ->> 'kept_cents'$$, '0');
-- Records
select t('every charge''s kept amount equals what its orders hold', 'postgres', $$select (count(*) filter (where c.applied_cents <> coalesce((select sum(a.cents) from seller_postage_applications a where a.charge_id = c.id), 0)))::text from seller_postage_charges c$$, '0');
select t('kept minus returned minus sent for review equals what is still kept', 'postgres', $$select ((select coalesce(sum(case kind when 'kept' then amount_cents when 'returned' then -amount_cents when 'return_due' then -amount_cents else 0 end), 0) from seller_postage_events) = (select sum(applied_cents) from seller_postage_charges))::text$$, 'true');
select t('the payout record agrees with the postage record', 'postgres', $$select ((select coalesce(sum(case reason when 'seller_postage_kept' then amount_cents else -amount_cents end), 0) from payout_ledger_events where reason in ('seller_postage_kept', 'seller_postage_returned')) = (select sum(applied_cents + return_due_cents) from seller_postage_charges))::text$$, 'true');
select t('no charge is ever above what was first recorded', 'postgres', $$select count(*)::text from seller_postage_charges where amount_cents > original_cents or applied_cents > original_cents$$, '0');
select t('a postage step cannot be edited', 'postgres', $$update seller_postage_events set amount_cents = 1 where kind = 'charged' returning 'changed'$$, 'ERROR: Postage records are permanent.');
select t('a postage step cannot be deleted', 'postgres', $$delete from seller_postage_events where kind = 'charged' returning 'gone'$$, 'ERROR: Postage records are permanent.');
select t('a charge cannot be deleted', 'postgres', $$delete from seller_postage_charges returning 'gone'$$, 'ERROR: Postage records are permanent.');
select t('the existing balance and other sellers'' orders never changed', 'postgres', $$select (t_fp() = (select v from t_keep where k = 'untouched_before'))::text$$, 'true');
-- Owner switch
select t('an Admin cannot switch collection', null, $$select set_seller_postage_settings('00000000-0000-0000-0000-0000000000a2', false, 72, 'admin attempt')::text$$, 'ERROR: Only the Owner can change postage collection.');
select t('the Owner switches collection off', null, $$select coalesce(set_seller_postage_settings('00000000-0000-0000-0000-0000000000c1', false, 48, 'Paused for review')::text, 'done')$$, '%');
select t('while off no charge is recorded', null, $$select seller_postage_charge(oid(511), 'production', 'free_shipping', 78, 0, 0, 78, 'easypost:shp_off', 'Free shipping offered by the seller.') ->> 'reason'$$, 'off');
select t('while off nothing is kept', null, $$select seller_postage_collect('00000000-0000-0000-0000-0000000000a1', 'k14') ->> 'off'$$, 'true');
select t('the change is in the history with who and why', 'postgres', $$select enabled::text || '/' || dispute_hours || '/' || reason from seller_postage_settings_history$$, 'false/48/Paused for review');
select t('the Owner switches it back on', null, $$select coalesce(set_seller_postage_settings('00000000-0000-0000-0000-0000000000c1', true, 72, 'Review finished')::text, 'done')$$, '%');
