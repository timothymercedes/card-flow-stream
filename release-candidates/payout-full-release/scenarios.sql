SELECT t.ok((SELECT instant_release_pct = 100 AND pending_release_pct = 0 FROM public.seller_trust WHERE user_id = t.m(1)), 'a new seller''s stored share became 100%, nothing left pending by tier');
SELECT t.ok((public.seller_payout_breakdown(t.m(1))->>'available_cents')::int = 891, 'the same $8.91 delivered sale is now fully available');
SELECT t.ok((public.seller_payout_breakdown(t.m(1))->>'pending_cents')::int = 0, 'nothing of that sale stays pending');
SELECT t.ok((SELECT instant_release_pct FROM public.seller_trust WHERE user_id = t.m(2)) = 100, 'a seller with 60 deliveries moved from 30% to 100%');
SELECT t.ok((public.seller_payout_breakdown(t.m(2))->>'available_cents')::int = 60 * 891, 'all 60 delivered sales are fully available');
SELECT t.ok(public.seller_release_pct(t.m(9)) = 100, 'a seller without a record yet gets 100%');
SELECT t.ok(public.payout_tier_pct(0) = 100 AND public.payout_tier_pct(49) = 100 AND public.payout_tier_pct(500) = 100, 'the share no longer depends on the number of deliveries');
-- The 4-hour wait stays.
INSERT INTO public.orders(id, seller_id, title, carrier_delivered_at, payout_eligible_at, seller_payout_amount) VALUES (t.m(7), t.m(3), 'just delivered', now() - interval '1 hour', now() + interval '3 hours', 20.00);
SELECT t.ok((public.seller_payout_breakdown(t.m(3))->>'available_cents')::int = 891, 'a sale delivered 1 hour ago is not available yet');
SELECT t.ok((public.seller_payout_breakdown(t.m(3))->'countdowns'->0->>'amount_cents')::int = 2000, 'its countdown shows the whole $20.00 becoming available');
UPDATE public.orders SET payout_eligible_at = now() - interval '1 minute', carrier_delivered_at = now() - interval '4 hours 1 minute' WHERE id = t.m(7);
SELECT t.ok((public.seller_payout_breakdown(t.m(3))->>'available_cents')::int = 2891, 'once 4 hours have passed the whole $20.00 is available');
-- Not delivered: stays pending.
INSERT INTO public.orders(id, seller_id, title, status, shipping_status, seller_payout_amount) VALUES (t.m(8), t.m(3), 'in transit', 'shipped', 'in_transit', 5.00);
SELECT t.ok((public.seller_payout_breakdown(t.m(3))->>'available_cents')::int = 2891 AND (public.seller_payout_breakdown(t.m(3))->>'pending_cents')::int = 500, 'a sale the carrier has not delivered stays pending in full');
-- Holds stay.
INSERT INTO public.disputes(order_id) VALUES (t.m(7));
SELECT t.ok((public.seller_payout_breakdown(t.m(3))->>'available_cents')::int = 891 AND (public.seller_payout_breakdown(t.m(3))->>'on_hold_cents')::int = 2000, 'a disputed sale is on hold, not available');
UPDATE public.disputes SET closed_at = now(), lifecycle_status = 'closed' WHERE order_id = t.m(7);
UPDATE public.orders SET payout_held = true, payout_hold_reason = 'review' WHERE id = t.m(7);
SELECT t.ok((public.seller_payout_breakdown(t.m(3))->>'on_hold_cents')::int = 2000, 'a sale held for review stays on hold');
UPDATE public.orders SET payout_held = false WHERE id = t.m(7);
-- Refunded orders earn nothing; money already paid out is not offered again.
UPDATE public.orders SET refunded_amount = 20 WHERE id = t.m(7);
SELECT t.ok((public.seller_payout_breakdown(t.m(3))->>'available_cents')::int = 891 AND (public.seller_payout_breakdown(t.m(3))->>'total_earnings_cents')::int = 1391, 'a refunded sale earns nothing');
UPDATE public.orders SET payout_paid_amount_cents = 89 WHERE seller_id = t.m(1);
SELECT t.ok((public.seller_payout_breakdown(t.m(1))->>'available_cents')::int = 802, 'the $0.89 already withdrawn under the old rule is not offered twice');
-- Protections stay.
SELECT t.ok((SELECT instant_release_pct FROM public.seller_trust WHERE user_id = t.m(4)) = 10, 'a seller with many late shipments keeps the protective 10%');
SELECT t.ok(public.seller_release_pct(t.m(5)) = 0 AND (public.seller_payout_breakdown(t.m(5))->>'available_cents')::int = 0, 'a frozen seller can withdraw nothing');
SELECT t.ok((SELECT frozen FROM public.seller_trust WHERE user_id = t.m(5)), 'the freeze itself was not lifted by the change');
SELECT t.ok(public.seller_release_pct(t.m(6)) = 50, 'a staff adjustment to 50% still applies');
SELECT t.ok((SELECT count(*) FROM public.fraud_flags) = 0, 'recomputing created no new flag on these sellers');
-- A later delivery keeps 100%.
SELECT t.seller(1, 1); SELECT public.recalc_seller_trust(t.m(1));
SELECT t.ok((SELECT instant_release_pct FROM public.seller_trust WHERE user_id = t.m(1)) = 100, 'after the next delivery the share is still 100%');
-- Staff reset.
INSERT INTO public.user_roles VALUES (t.m(2), 'admin');
DO $$ BEGIN
  PERFORM set_config('test.role', 'authenticated', false); PERFORM set_config('test.uid', t.m(1)::text, false); PERFORM set_config('test.unlocked', 'yes', false);
  BEGIN PERFORM public.admin_reset_seller_trust(t.m(6), 'x'); PERFORM t.ok(false, 'member reset refused');
  EXCEPTION WHEN OTHERS THEN PERFORM t.ok(SQLERRM = 'admin only', 'a member cannot reset a seller''s standing'); END;
  PERFORM set_config('test.uid', t.m(2)::text, false); PERFORM set_config('test.unlocked', '', false);
  BEGIN PERFORM public.admin_reset_seller_trust(t.m(6), 'x'); PERFORM t.ok(false, 'admin without code refused');
  EXCEPTION WHEN OTHERS THEN PERFORM t.ok(SQLERRM = 'Personal staff authorization required', 'an Admin without the personal code unlocked cannot reset it'); END;
  PERFORM set_config('test.unlocked', 'yes', false);
  PERFORM public.admin_reset_seller_trust(t.m(6), 'rehearsal');
  PERFORM t.ok((SELECT instant_release_pct = 100 AND pending_release_pct = 0 AND manual_override_pct IS NULL FROM public.seller_trust WHERE user_id = t.m(6)), 'an Admin reset returns the seller to the full share and records it');
  PERFORM set_config('test.role', '', false); PERFORM set_config('test.uid', '', false);
END $$;
