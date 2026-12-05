-- Invented people and orders only. Order states mirror the live table on Dec 5 2026
-- (cancelled/cancelled x2, cancelled/paid, cancelled/refunded, pending/failed) plus every other state the app writes.
CREATE TABLE public.t_results(n serial, name text, ok boolean);
GRANT ALL ON public.t_results, public.t_results_n_seq TO authenticator, anon, authenticated, service_role;
-- Runs one statement the way the hosted API would for that role and member, and records the outcome.
CREATE FUNCTION public.t(_name text, _role text, _uid text, _sql text, _expect text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE got text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('role', _role, 'sub', coalesce(_uid, ''))::text, true);
  EXECUTE format('SET LOCAL ROLE %I', _role);
  BEGIN EXECUTE _sql INTO got; got := coalesce(got, 'null'); EXCEPTION WHEN OTHERS THEN got := 'ERROR: ' || SQLERRM; END;
  RESET ROLE;
  INSERT INTO public.t_results(name, ok) VALUES (_name || ' -> ' || left(got, 80), got LIKE _expect);
END $$;
CREATE FUNCTION public.t_member_cols() RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(quote_ident(attname), ',' ORDER BY attnum) FROM pg_attribute
  WHERE attrelid = 'public.orders'::regclass AND attnum > 0 AND NOT attisdropped
    AND attname NOT IN ('ship_name','ship_address','ship_city','ship_zip') $$;
-- people: 5 seller, 6 buyer, 7 another seller, 8 unrelated member, 9 admin, a owner, b moderator
SET session_replication_role = replica; -- seed exact states without firing the order rules
INSERT INTO public.profiles(id, username) VALUES
 ('00000000-0000-0000-0000-000000000005','seller'),('00000000-0000-0000-0000-000000000006','buyer'),
 ('00000000-0000-0000-0000-000000000007','seller2'),('00000000-0000-0000-0000-000000000008','stranger'),
 ('00000000-0000-0000-0000-000000000009','admin'),('00000000-0000-0000-0000-00000000000a','owner'),
 ('00000000-0000-0000-0000-00000000000b','moderator');
INSERT INTO auth.users(id) SELECT id FROM public.profiles;
INSERT INTO public.user_roles(user_id, role) VALUES ('00000000-0000-0000-0000-000000000009','admin'),
 ('00000000-0000-0000-0000-00000000000a','owner'),('00000000-0000-0000-0000-00000000000b','moderator');
INSERT INTO public.orders(id, buyer_id, seller_id, title, amount, status, payment_status, paid_at, ship_name, ship_address, ship_city, ship_state, ship_zip, ship_country)
SELECT ('00000000-0000-0000-0000-0000000001' || lpad(n::text, 2, '0'))::uuid, '00000000-0000-0000-0000-000000000006',
       CASE WHEN n = 12 THEN '00000000-0000-0000-0000-000000000007' ELSE '00000000-0000-0000-0000-000000000005' END::uuid,
       'Order ' || n, 25, st, ps, CASE WHEN paid THEN now() END, 'Test Buyer', n || ' Test Street', 'Buffalo', 'NY', '14201', 'US'
FROM (VALUES (1,'pending','awaiting_payment',false),(2,'pending','failed',false),(3,'pending','paid',true),(4,'shipped','paid',true),
             (5,'delivered','paid',true),(6,'cancelled','cancelled',false),(7,'cancelled','paid',true),(8,'cancelled','refunded',true),
             (9,'pending','refunded',true),(10,'shipped','partial_refund',true),(11,'delivered','disputed',true),(12,'pending','paid',true),
             (13,'pending','awaiting_payment',false),(14,'pending','paid',true)) v(n, st, ps, paid);
SET session_replication_role = origin;
