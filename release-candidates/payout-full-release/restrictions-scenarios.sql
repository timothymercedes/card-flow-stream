-- Payout protection under the 100% rule. Sellers s(1)..s(9); staff s(90) Admin, s(91) Owner.
INSERT INTO public.user_roles VALUES (t.s(90), 'admin'), (t.s(91), 'owner');
SELECT t.ok((SELECT count(*) FROM public.seller_payout_restrictions WHERE seller_id = t.m(4) AND ended_at IS NULL AND pct = 10 AND reasons = '{late_rate}') = 1, 'applying the change gave the already reduced seller a record naming late shipments');
SELECT t.ok((SELECT count(*) FROM public.notifications WHERE user_id = t.m(4) AND body LIKE '%reduced to 10%%late shipments%appeal%') = 1, 'and one notice with the share, the reason, the automatic return and the appeal');

-- Refunds.
SELECT t.recent(1, 20); SELECT t.mark(1, 4, 'refund');
SELECT t.ok(t.pct(1) = 10, 'four refunded orders in twenty (20%) reduce the share to 10%');
SELECT t.ok((SELECT metrics->>'refunds_counted' = '4' AND metrics->>'paid_orders' = '20' AND reasons = '{refund_rate}' FROM public.seller_payout_restrictions WHERE seller_id = t.s(1) AND ended_at IS NULL), 'the record keeps the grounds: 4 refunds counted of 20 paid orders');
SELECT t.pct(1);
SELECT t.ok((SELECT instant_release_pct FROM public.seller_trust WHERE user_id = t.s(1)) = 10 AND (SELECT count(*) FROM public.seller_payout_restrictions WHERE seller_id = t.s(1)) = 1 AND (SELECT count(*) FROM public.notifications WHERE user_id = t.s(1)) = 1, 'checking again writes no second record and sends no second notice');
UPDATE public.orders SET lost_marked_at = now() WHERE id IN (SELECT id FROM public.orders WHERE seller_id = t.s(1) AND refunded_amount > 0 ORDER BY id LIMIT 2);
SELECT t.ok(t.pct(1) = 100, 'two of those refunds were packages the carrier lost: they are not counted and 100% returns by itself');
SELECT t.ok((SELECT end_reason = 'resolved' AND ended_at IS NOT NULL FROM public.seller_payout_restrictions WHERE seller_id = t.s(1)), 'the record is closed as resolved, not removed');
SELECT t.ok((SELECT count(*) FROM public.notifications WHERE user_id = t.s(1) AND body LIKE '%back to 100%%') = 1, 'the seller is told the share is back to 100%');
SELECT t.recent(2, 20); SELECT t.mark(2, 4, 'refund');
UPDATE public.orders SET insurance_status = 'claim_approved' WHERE id IN (SELECT id FROM public.orders WHERE seller_id = t.s(2) AND refunded_amount > 0 ORDER BY id LIMIT 2);
SELECT t.ok(t.pct(2) = 100, 'refunds covered by an approved shipping insurance claim are not counted');

-- Staff exclusions.
SELECT t.recent(3, 20); SELECT t.mark(3, 4, 'refund'); SELECT t.ok(t.pct(3) = 10, 'another seller with 20% refunds is reduced');
CREATE TEMP TABLE o3 AS SELECT id FROM public.orders WHERE seller_id = t.s(3) AND refunded_amount > 0 ORDER BY id LIMIT 2;
GRANT SELECT ON o3 TO authenticated;
SET test.role = 'authenticated';
SET test.uid = '00000000-0000-4000-9000-000000000003';
SELECT t.ok(t.refused($$SELECT public.exclude_order_from_seller_risk((SELECT id FROM o3 LIMIT 1), 'refund', 'buyer changed their mind')$$, 'admin only'), 'a seller cannot exclude their own orders');
SET test.uid = '00000000-0000-4000-9000-000000000090';
SELECT t.ok(t.refused($$SELECT public.exclude_order_from_seller_risk((SELECT id FROM o3 LIMIT 1), 'refund', 'buyer changed their mind')$$, 'Personal staff authorization required'), 'an Admin without their staff code entered cannot either');
SET test.unlocked = 'yes';
SELECT t.ok(t.refused($$SELECT public.exclude_order_from_seller_risk((SELECT id FROM o3 LIMIT 1), 'refund', 'short')$$, 'reason'), 'an exclusion needs a written reason');
SELECT public.exclude_order_from_seller_risk(id, 'refund', 'Buyer cancelled before shipment; seller not at fault') FROM o3;
SELECT t.ok((SELECT instant_release_pct FROM public.seller_trust WHERE user_id = t.s(3)) = 100, 'once an Admin records two refunds as outside the seller''s control, 100% returns at once');
SELECT t.ok(t.refused($$SELECT public.exclude_order_from_seller_risk((SELECT id FROM o3 LIMIT 1), 'refund', 'Buyer cancelled before shipment again')$$, 'seller_risk_exclusions_one_active'), 'the same order cannot be excluded twice');
SELECT public.revoke_seller_risk_exclusion((SELECT id FROM public.seller_risk_exclusions WHERE order_id = (SELECT id FROM o3 LIMIT 1)), 'Recorded on the wrong order by mistake');
SELECT t.ok((SELECT instant_release_pct FROM public.seller_trust WHERE user_id = t.s(3)) = 100 AND (SELECT count(*) FROM public.seller_risk_exclusions WHERE revoked_at IS NOT NULL) = 1, 'a withdrawn exclusion stays on record (3 of 20 = 15% is not above the limit)');
RESET test.unlocked; RESET test.uid; RESET test.role;

-- Disputes.
SELECT t.recent(4, 20); SELECT t.mark(4, 2, 'dispute');
SELECT t.ok(t.pct(4) = 10, 'two disputed orders in twenty (10%) reduce the share to 10%');
UPDATE public.disputes SET lifecycle_status = 'rejected' WHERE order_id IN (SELECT id FROM public.orders WHERE seller_id = t.s(4));
SELECT t.ok(t.pct(4) = 100, 'disputes decided in the seller''s favour are not counted and 100% returns');

-- Late shipments and a change of level.
SELECT t.recent(5, 20); SELECT t.mark(5, 4, 'late');
SELECT t.ok(t.pct(5) = 30, 'four late shipments in twenty (20%) reduce the share to 30%');
SELECT t.mark(5, 3, 'late');
SELECT t.ok(t.pct(5) = 10, 'seven late in twenty (35%) reduce it to 10%');
SELECT t.ok((SELECT count(*) FROM public.seller_payout_restrictions WHERE seller_id = t.s(5) AND end_reason = 'level_changed' AND pct = 30) = 1 AND (SELECT count(*) FROM public.seller_payout_restrictions WHERE seller_id = t.s(5) AND ended_at IS NULL AND pct = 10) = 1, 'the 30% record is closed and a 10% record opened');
SELECT t.ok((SELECT count(*) FROM public.notifications WHERE user_id = t.s(5)) = 2, 'the seller is told about each level');

-- Appeal.
SET test.role = 'authenticated'; SET test.uid = '00000000-0000-4000-9000-000000000005'; SET ROLE authenticated;
INSERT INTO public.restriction_appeals(user_id, restriction_kind, restriction_ref, message) SELECT auth.uid(), 'payout_reduction', id, 'The post office was closed for a week after the storm.' FROM public.seller_payout_restrictions WHERE ended_at IS NULL;
SELECT t.ok((SELECT count(*) FROM public.restriction_appeals WHERE restriction_kind = 'payout_reduction') = 1, 'the seller can file an appeal against the reduction');
SELECT t.ok((SELECT count(*) FROM public.seller_payout_restrictions) = 2 AND (SELECT count(*) FROM public.seller_payout_restrictions WHERE seller_id <> auth.uid()) = 0, 'a seller reads only their own reduction records');
SELECT t.ok(t.refused($$INSERT INTO public.seller_payout_restrictions(seller_id, pct, reasons, metrics) VALUES (auth.uid(), 10, '{x}', '{}')$$, 'permission denied'), 'a browser cannot write reduction records');
SELECT t.ok(t.refused($$INSERT INTO public.seller_risk_exclusions(order_id, seller_id, kind, reason, recorded_by) VALUES (gen_random_uuid(), auth.uid(), 'late', 'not my fault at all', auth.uid())$$, 'permission denied'), 'a browser cannot write exclusions');
SELECT t.ok(t.refused($$SELECT public.lift_payout_restriction(gen_random_uuid(), auth.uid(), auth.uid(), 'please')$$, 'permission denied'), 'a browser cannot lift a reduction');
RESET ROLE; RESET test.uid; RESET test.role;
SELECT t.ok(t.refused($$SELECT public.lift_payout_restriction((SELECT id FROM public.seller_payout_restrictions WHERE seller_id = t.s(5) AND ended_at IS NULL), t.s(5), t.s(5), 'approving myself')$$, 'admin only'), 'a seller cannot approve their own appeal');
SELECT t.ok(t.refused($$SELECT public.lift_payout_restriction((SELECT id FROM public.seller_payout_restrictions WHERE seller_id = t.s(5) AND ended_at IS NULL), t.s(4), t.s(90), 'wrong member')$$, 'not found for this seller'), 'an appeal cannot lift another seller''s reduction');
SELECT public.lift_payout_restriction((SELECT id FROM public.seller_payout_restrictions WHERE seller_id = t.s(5) AND ended_at IS NULL), t.s(5), t.s(90), 'Storm closure confirmed');
SELECT t.ok((SELECT instant_release_pct FROM public.seller_trust WHERE user_id = t.s(5)) = 100, 'an approved appeal returns the seller to 100%');
SELECT t.ok((SELECT ended_by = t.s(90) AND end_note = 'Storm closure confirmed' AND relief_until > now() + interval '29 days' FROM public.seller_payout_restrictions WHERE seller_id = t.s(5) AND end_reason = 'appeal_approved'), 'the record keeps who approved it, the note and the 30-day review period');
SELECT t.pct(5);
SELECT t.ok((SELECT instant_release_pct FROM public.seller_trust WHERE user_id = t.s(5)) = 100 AND (SELECT count(*) FROM public.seller_payout_restrictions WHERE seller_id = t.s(5) AND ended_at IS NULL) = 0, 'during the review period the reduction is not re-imposed');
ALTER TABLE public.seller_payout_restrictions DISABLE TRIGGER seller_payout_restrictions_guard;
UPDATE public.seller_payout_restrictions SET relief_until = now() - interval '1 minute' WHERE seller_id = t.s(5) AND end_reason = 'appeal_approved';
ALTER TABLE public.seller_payout_restrictions ENABLE TRIGGER seller_payout_restrictions_guard;
SELECT t.ok(t.pct(5) = 10, 'after the review period, grounds that still exist reduce the share again');
SELECT t.ok((SELECT count(*) FROM public.notifications WHERE user_id = t.s(5) AND body LIKE '%reduced to 10%%') = 2 AND (SELECT count(*) FROM public.seller_payout_restrictions WHERE seller_id = t.s(5) AND ended_at IS NULL) = 1, 'with a new record and a new notice');

-- Permanent records.
SELECT t.ok(t.refused($$DELETE FROM public.seller_payout_restrictions$$, 'permanent'), 'no one, the server included, can delete a reduction record');
SELECT t.ok(t.refused($$UPDATE public.seller_payout_restrictions SET end_note = 'rewritten' WHERE ended_at IS NOT NULL$$, 'only be closed once'), 'a closed record cannot be rewritten');
SELECT t.ok(t.refused($$UPDATE public.seller_payout_restrictions SET pct = 30 WHERE ended_at IS NULL$$, 'only be closed once'), 'an open record''s share and grounds cannot be edited');
SELECT t.ok(t.refused($$DELETE FROM public.seller_risk_exclusions$$, 'permanent'), 'exclusion records cannot be deleted');

-- Unchanged protections.
SELECT t.recent(6, 20); SELECT t.mark(6, 6, 'refund');
SELECT t.pct(6);
SELECT t.ok((SELECT frozen FROM public.seller_trust WHERE user_id = t.s(6)) AND (SELECT count(*) FROM public.fraud_flags WHERE user_id = t.s(6) AND flag_type = 'auto_freeze_payouts') = 1, 'the freeze above 25% refunds works as before, with its flag');
SELECT t.recent(7, 5); SELECT t.mark(7, 3, 'refund');
SELECT t.pct(7);
SELECT t.ok((SELECT instant_release_pct FROM public.seller_trust WHERE user_id = t.s(7)) = 100 AND (SELECT count(*) FROM public.seller_payout_restrictions WHERE seller_id = t.s(7)) = 0, 'a seller with fewer than ten recent orders is never reduced on rates');
SELECT t.recent(8, 3);
SELECT t.pct(8);
SELECT t.ok((SELECT instant_release_pct FROM public.seller_trust WHERE user_id = t.s(8)) = 100 AND (SELECT count(*) FROM public.notifications WHERE user_id = t.s(8)) = 0, 'a brand-new seller gets 100% and no notice');
-- A notice fault never blocks the payout step.
SELECT t.recent(9, 20); SELECT t.mark(9, 4, 'late'); SET test.notices_down = 'yes';
SELECT t.ok(t.pct(9) = 30, 'when notices are down the payout step still completes');
SELECT t.ok((SELECT count(*) FROM public.seller_payout_restrictions WHERE seller_id = t.s(9) AND ended_at IS NULL) = 1, 'and the record is still written');
RESET test.notices_down;
DO $$ BEGIN RAISE NOTICE 'info  reduced seller: % cents available of % delivered', public.seller_payout_breakdown(t.s(9))->>'available_cents', 20 * 891; END $$;
SELECT t.ok((public.seller_payout_breakdown(t.s(9))->>'available_cents')::int BETWEEN 20 * 267 AND 20 * 268, 'a reduced seller is offered 30% of each delivered sale');
