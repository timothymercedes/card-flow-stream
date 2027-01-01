-- Fixture rows only (written with triggers off, as a copy of existing records would be).
SET session_replication_role = replica;
UPDATE public.listings SET quantity = 3, sold_count = 1 WHERE id = '00000000-0000-0000-0000-000000000240';
UPDATE public.offers SET created_at = now() - interval '5 hours' WHERE id = '00000000-0000-0000-0000-000000003240';
UPDATE public.listings SET closed_at = now() - interval '3 hours 5 minutes' WHERE id = '00000000-0000-0000-0000-000000000240';
DELETE FROM public.orders WHERE listing_id = '00000000-0000-0000-0000-000000000240' AND buyer_id = '00000000-0000-0000-0000-000000000006';
INSERT INTO public.orders(id, listing_id, buyer_id, seller_id, title, amount, shipping_amount, ship_name, ship_address, ship_city, ship_state, ship_zip, status, payment_status, quantity, created_at, paid_at, stripe_payment_intent_id) VALUES
 ('00000000-0000-0000-0000-000000007101','00000000-0000-0000-0000-000000000240','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000005','earlier unit, paid two days ago',100,0,'n','a','c','NY','14207','pending','paid',1, now() - interval '2 days', now() - interval '2 days', 'pi_earlier'),
 ('00000000-0000-0000-0000-000000007102','00000000-0000-0000-0000-000000000240','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000005','accepted offer, unpaid',78,0,'n','a','c','NY','14207','pending','awaiting_payment',1, now() - interval '4 hours', NULL, NULL),
 ('00000000-0000-0000-0000-000000007130',NULL,'00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000005','paid, waiting for a label',20,0.8,'Pat Buyer','285 Old Rd Apt 2','Buffalo','New York','14207','pending','paid',1, now() - interval '1 day', now() - interval '1 day', 'pi_addr');
SET session_replication_role = origin;
