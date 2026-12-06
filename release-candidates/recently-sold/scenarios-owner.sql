-- State changes after publication: a sale disappears the moment it stops qualifying.
INSERT INTO public.disputes(order_id, reporter_id, reporter_username, reason, description) VALUES ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000006','private_buyer_name','r','d');
SELECT public.t('a sale disappears as soon as a dispute is opened', 'anon', NULL, $q$SELECT count(*)::text FROM public.get_public_recently_sold(24) WHERE title = 'OK marketplace'$q$, '0');
SET session_replication_role = replica;
UPDATE public.orders SET payment_status = 'refunded', refunded_amount = 25, refunded_at = now() WHERE id = '00000000-0000-0000-0000-000000000002';
SET session_replication_role = origin;
SELECT public.t('a sale disappears as soon as it is refunded', 'anon', NULL, $q$SELECT count(*)::text FROM public.get_public_recently_sold(24) WHERE title = 'OK pb store'$q$, '0');
-- Volume: 20,000 more invented eligible sales.
SET session_replication_role = replica;
INSERT INTO public.orders(listing_id, buyer_id, seller_id, title, amount, ship_name, ship_address, ship_city, ship_zip, status, payment_status, paid_at, delivered_at, shipping_status)
SELECT '00000000-0000-0000-0000-000000000201','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000005','Bulk ' || g, 10, 'Buyer Person','1 Test Street','Buyertown','10001','delivered','paid', timestamptz '2026-10-01' - make_interval(mins => g), now(), 'delivered' FROM generate_series(1, 20000) g;
SET session_replication_role = origin;
ANALYZE public.orders;
SELECT public.t('never returns more than 24 even with 20,000 eligible sales', 'anon', NULL, $q$SELECT count(*)::text FROM public.get_public_recently_sold(100000)$q$, '24');
DO $$ DECLARE t0 timestamptz := clock_timestamp(); ms numeric; BEGIN
  PERFORM * FROM public.get_public_recently_sold(24);
  ms := round(extract(epoch FROM clock_timestamp() - t0) * 1000);
  INSERT INTO public.t_results(name, ok) VALUES ('20,000 eligible sales answered without any new index -> ' || ms || ' ms (local machine; limit 2000 ms)', ms < 2000);
END $$;
\ir rollback.sql
INSERT INTO public.t_results(name, ok) SELECT 'rollback removes the function -> ' || count(*), count(*) = 0 FROM pg_proc WHERE proname = 'get_public_recently_sold';
