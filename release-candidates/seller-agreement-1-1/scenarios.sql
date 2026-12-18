SELECT t.ok(NOT t.may_sell(t.u(1)), 'a seller on version 1.0 cannot publish a listing or start a sale show until they accept 1.1');
SELECT t.ok((SELECT count(*) FROM public.notifications WHERE user_id = t.u(1) AND type = 'seller_agreement_reaccept') = 1, 'that seller gets one notice');
SELECT t.ok((SELECT seller_status = 'approved' AND verification_status = 'approved' AND stripe_account_id = 'acct_1' AND is_seller FROM public.profiles WHERE id = t.u(1)), 'their approval, identity verification and payout account are untouched');
SELECT t.ok((SELECT count(*) FROM public.orders WHERE seller_id = t.u(1) AND status = 'paid') = 1, 'their existing orders are untouched');
SELECT t.ok((SELECT NOT seller_agreement_review_required FROM public.profiles WHERE id = t.u(4)) AND t.may_sell(t.u(4)), 'a seller already on 1.1 is not asked again');
SELECT t.ok((SELECT count(*) FROM public.notifications WHERE user_id IN (t.u(2), t.u(3), t.u(4))) = 0, 'buyers, new sellers and sellers on 1.1 get no notice');
SET test.uid = '00000000-0000-4000-9000-000000000001';
SELECT public.accept_seller_agreement('1.1', 'rehearsal');
SELECT t.ok(t.may_sell(t.u(1)), 'after accepting 1.1 the seller can sell again');
SELECT t.ok((SELECT count(*) FROM public.legal_acceptances WHERE user_id = t.u(1) AND document_type = 'seller_agreement' AND version = '1.1' AND accepted_at IS NOT NULL) = 1, 'the acceptance is recorded with version, date, time and seller');
SELECT t.ok((SELECT count(*) FROM public.legal_acceptances WHERE user_id = t.u(1) AND version = '1.0' AND accepted_at < now() - interval '29 days') = 1, 'the earlier 1.0 acceptance record is kept unchanged');
SELECT public.accept_seller_agreement('1.1', 'again');
SELECT t.ok((SELECT count(*) FROM public.legal_acceptances WHERE user_id = t.u(1) AND version = '1.1') = 1, 'accepting again creates no second record');
RESET test.uid;
\i apply.sql
SELECT t.ok(t.may_sell(t.u(1)) AND (SELECT count(*) FROM public.notifications WHERE user_id = t.u(1)) = 1, 'running the step again does not ask a seller who accepted 1.1, and sends no second notice');
UPDATE public.profiles SET seller_agreement_version = '1.0', seller_agreement_review_required = true WHERE id = t.u(4);
\i rollback.sql
SELECT t.ok(t.may_sell(t.u(4)) AND (SELECT count(*) FROM public.legal_acceptances) = 2, 'undo withdraws the requirement and removes no record');
