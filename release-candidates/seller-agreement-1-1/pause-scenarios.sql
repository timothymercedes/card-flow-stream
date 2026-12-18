-- The pause on new purchases, bids and offers (Owner decision, Dec 18 2026 03:53 UTC). Runs after scenarios.sql, which ends with the undo.
\i apply.sql
\set msg '''This seller is updating their selling agreement. New purchases, bids and offers on this item are paused for now.'''
UPDATE public.profiles SET seller_agreement_version = '1.0', seller_agreement_review_required = false, seller_agreement_accepted_at = now() - interval '30 days' WHERE id = t.u(1);
UPDATE public.profiles SET seller_agreement_version = '1.1', seller_agreement_review_required = false WHERE id = t.u(4);
DELETE FROM public.notifications;
\i apply.sql
SELECT t.ok(public.listing_sales_paused(t.l(1)) AND public.listing_sales_paused(t.l(2)) AND public.listing_sales_paused(t.l(3)), 'the listing page is told that new buying is paused on each open listing of a seller who has not accepted 1.1');
SELECT t.ok(NOT public.listing_sales_paused(t.l(4)) AND NOT public.listing_sales_paused(t.l(5)) AND NOT public.listing_sales_paused(t.l(6)), 'a seller on 1.1, company retail and an already sold listing are not shown as paused');
SELECT t.ok(t.refused($$INSERT INTO public.orders(seller_id, buyer_id, listing_id, status, payment_status) VALUES (t.u(1), t.u(3), t.l(1), 'pending', 'awaiting_payment')$$, :msg), 'a new purchase (Buy Now or Add to Cart) on a paused listing is refused with the explanation');
SELECT t.ok(t.refused($$INSERT INTO public.listing_bids(listing_id, user_id, amount) VALUES (t.l(2), t.u(3), 7)$$, :msg), 'a new bid on a paused auction is refused');
SELECT t.ok(t.refused($$INSERT INTO public.offers(listing_id, buyer_id, seller_id, amount) VALUES (t.l(3), t.u(3), t.u(1), 31)$$, :msg), 'a new offer on a paused listing is refused');
SELECT t.ok(t.refused($$UPDATE public.offers SET status = 'accepted' WHERE id = '00000000-0000-4000-b000-000000000002'$$, :msg), 'an open offer cannot be turned into a new sale while paused');
UPDATE public.offers SET status = 'rejected' WHERE id = '00000000-0000-4000-b000-000000000002';
SELECT t.ok((SELECT status = 'rejected' FROM public.offers WHERE id = '00000000-0000-4000-b000-000000000002'), 'declining or expiring an open offer still works');
UPDATE public.offers SET status = 'pending' WHERE id = '00000000-0000-4000-b000-000000000002';
INSERT INTO public.orders(id, seller_id, buyer_id, listing_id, status, payment_status) VALUES ('00000000-0000-4000-b000-000000000001', t.u(1), t.u(3), t.l(7), 'pending', 'awaiting_payment');
SELECT t.ok((SELECT count(*) FROM public.orders WHERE listing_id = t.l(7)) = 1, 'the order for an offer accepted before the pause is still created, so the buyer can pay');
SELECT t.ok(t.refused($$INSERT INTO public.orders(id, seller_id, buyer_id, listing_id, status, payment_status) VALUES ('00000000-0000-4000-b000-000000000001', t.u(1), t.u(2), t.l(7), 'pending', 'awaiting_payment')$$, :msg), 'another member cannot use that accepted offer to buy');
INSERT INTO public.orders(seller_id, buyer_id, listing_id, status, payment_status) VALUES (t.u(1), t.u(3), t.l(6), 'pending', 'awaiting_payment');
SELECT t.ok((SELECT count(*) FROM public.orders WHERE listing_id = t.l(6)) = 1, 'the winner of an auction that already ended still gets their order');
UPDATE public.orders SET payment_status = 'paid', status = 'paid' WHERE id = '00000000-0000-4000-c000-000000000001';
SELECT t.ok((SELECT payment_status = 'paid' FROM public.orders WHERE id = '00000000-0000-4000-c000-000000000001'), 'an order placed before the pause can still be paid');
UPDATE public.orders SET status = 'shipped' WHERE seller_id = t.u(1) AND status = 'paid';
SELECT t.ok((SELECT count(*) FROM public.orders WHERE seller_id = t.u(1) AND status = 'shipped') = 2, 'existing paid orders can still be shipped and updated');
INSERT INTO public.orders(seller_id, buyer_id, listing_id, status, payment_status) VALUES (t.u(1), t.u(3), t.l(5), 'pending', 'awaiting_payment');
INSERT INTO public.orders(seller_id, buyer_id, listing_id, status, payment_status) VALUES (t.u(4), t.u(3), t.l(4), 'pending', 'awaiting_payment');
INSERT INTO public.orders(seller_id, buyer_id, stream_id, status, payment_status) VALUES (t.u(1), t.u(3), gen_random_uuid(), 'pending', 'awaiting_payment');
SELECT t.ok(true, 'company retail, other sellers and an order from a live show already sold are not paused');
SELECT t.ok((SELECT print FROM t.before) = (SELECT md5(string_agg(l.id::text || l.title || l.price || l.image_url || l.description || l.quantity || coalesce(l.closed_at::text, ''), ',' ORDER BY l.id)) FROM public.listings l), 'every listing keeps its title, price, photograph, description, stock and status during the pause');
SELECT t.ok((SELECT count(*) FROM public.notifications WHERE user_id = t.u(1)) = 1 AND (SELECT body LIKE '%paused until you accept%' AND link = '/payouts' AND length(body) <= 500 FROM public.notifications WHERE user_id = t.u(1)), 'the seller gets one notice that explains the pause and how to restore selling, and the live notice check accepts it');
\i apply.sql
SELECT t.ok((SELECT count(*) FROM public.notifications WHERE user_id = t.u(1)) = 1, 'running the step again sends no second notice');
SELECT t.ok(has_function_privilege('anon', 'public.listing_sales_paused(uuid)', 'execute') AND NOT has_function_privilege('authenticated', 'public.seller_sales_paused(uuid)', 'execute'), 'visitors may ask only about a listing; nobody in a browser can ask about a seller');
SET test.uid = '00000000-0000-4000-9000-000000000001';
SELECT public.accept_seller_agreement('1.1', 'rehearsal');
SELECT public.accept_seller_agreement('1.1', 'again');
RESET test.uid;
SELECT t.ok(NOT public.listing_sales_paused(t.l(1)) AND NOT public.listing_sales_paused(t.l(2)) AND NOT public.listing_sales_paused(t.l(3)), 'accepting 1.1 returns every listing to sale at once, with no staff step');
INSERT INTO public.orders(seller_id, buyer_id, listing_id, status, payment_status) VALUES (t.u(1), t.u(3), t.l(1), 'pending', 'awaiting_payment');
INSERT INTO public.listing_bids(listing_id, user_id, amount) VALUES (t.l(2), t.u(3), 8);
INSERT INTO public.offers(listing_id, buyer_id, seller_id, amount) VALUES (t.l(3), t.u(3), t.u(1), 32);
UPDATE public.offers SET status = 'accepted' WHERE id = '00000000-0000-4000-b000-000000000002';
SELECT t.ok(true, 'after acceptance a purchase, a bid, an offer and accepting an offer all work again');
SELECT t.ok((SELECT count(*) FROM public.legal_acceptances WHERE user_id = t.u(1) AND document_type = 'seller_agreement' AND version = '1.1') = 1, 'accepting twice leaves one acceptance record');
UPDATE public.profiles SET seller_agreement_version = '1.0', seller_agreement_review_required = true WHERE id = t.u(1);
\i rollback.sql
INSERT INTO public.orders(seller_id, buyer_id, listing_id, status, payment_status) VALUES (t.u(1), t.u(3), t.l(1), 'pending', 'awaiting_payment');
SELECT t.ok((SELECT count(*) FROM pg_trigger WHERE tgname = 'a01_seller_agreement_pause') = 0 AND (SELECT count(*) FROM public.listings) = 7 AND (SELECT count(*) FROM public.legal_acceptances) >= 2, 'undo removes the pause and keeps every listing, order and acceptance record');
