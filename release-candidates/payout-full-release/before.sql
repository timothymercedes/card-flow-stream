-- The rule as it runs today, on the same records.
SELECT t.seller(1, 1); SELECT t.seller(2, 60); SELECT t.seller(3, 1); SELECT t.seller(5, 1); SELECT t.seller(6, 1);
-- Seller 4: ten recent orders, four shipped late (protective reduction to 10%).
SELECT t.seller(4, 10); UPDATE public.orders SET is_late_shipment = true WHERE id IN (SELECT id FROM public.orders WHERE seller_id = t.m(4) LIMIT 4);
SELECT public.recalc_seller_trust(t.m(i)) FROM generate_series(1, 6) i;
UPDATE public.seller_trust SET frozen = true WHERE user_id = t.m(5);
UPDATE public.seller_trust SET manual_override_pct = 50 WHERE user_id = t.m(6);
SELECT t.ok((SELECT instant_release_pct FROM public.seller_trust WHERE user_id = t.m(1)) = 10, 'today: a new seller is limited to 10%');
SELECT t.ok((public.seller_payout_breakdown(t.m(1))->>'available_cents')::int = 89, 'today: an $8.91 delivered sale gives a new seller $0.89');
SELECT t.ok((SELECT instant_release_pct FROM public.seller_trust WHERE user_id = t.m(2)) = 30, 'today: 60 deliveries give 30%');
SELECT t.ok(public.seller_release_pct(t.m(9)) = 10, 'today: a seller without a record gets 10%');
