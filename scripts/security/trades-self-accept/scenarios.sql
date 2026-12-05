\set ON_ERROR_STOP 1
CREATE TEMP TABLE results(n serial, name text, ok boolean); GRANT ALL ON results, results_n_seq TO authenticated;
INSERT INTO public.trades(id,from_user,to_user) VALUES ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002');
CREATE FUNCTION pg_temp.attempt(_name text, _uid uuid, _sql text, _expect text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE got text; n int;
BEGIN
  PERFORM set_config('test.uid', _uid::text, true);
  BEGIN EXECUTE _sql; GET DIAGNOSTICS n = ROW_COUNT; got := 'rows:' || n; EXCEPTION WHEN OTHERS THEN got := SQLERRM; END;
  INSERT INTO results(name, ok) VALUES (_name || ' -> ' || got, got LIKE _expect);
END $$;
SET ROLE authenticated;
SELECT pg_temp.attempt('sender writes accepted directly', '00000000-0000-0000-0000-000000000001', $q$UPDATE public.trades SET status='accepted' WHERE id='00000000-0000-0000-0000-0000000000a1'$q$, 'permission denied%');
SELECT pg_temp.attempt('recipient writes accepted directly', '00000000-0000-0000-0000-000000000002', $q$UPDATE public.trades SET status='accepted' WHERE id='00000000-0000-0000-0000-0000000000a1'$q$, 'permission denied%');
SELECT pg_temp.attempt('sender accepts own offer through the trade action', '00000000-0000-0000-0000-000000000001', $q$SELECT public.trade_action('00000000-0000-0000-0000-0000000000a1','accept')$q$, 'Only recipient can accept a pending offer');
SELECT pg_temp.attempt('outsider accepts through the trade action', '00000000-0000-0000-0000-000000000003', $q$SELECT public.trade_action('00000000-0000-0000-0000-0000000000a1','accept')$q$, 'Trade not found or not allowed');
RESET ROLE;
INSERT INTO results(name, ok) SELECT 'offer still pending after all refused attempts', status='pending' FROM public.trades;
-- Second layer on its own: even if the table permission were granted back by mistake, the block policy still refuses.
GRANT UPDATE, INSERT ON public.trades TO authenticated;
SET ROLE authenticated;
SELECT pg_temp.attempt('sender direct write with table permission restored', '00000000-0000-0000-0000-000000000001', $q$UPDATE public.trades SET status='accepted' WHERE id='00000000-0000-0000-0000-0000000000a1'$q$, 'rows:0');
SELECT pg_temp.attempt('member inserts a pre-accepted trade', '00000000-0000-0000-0000-000000000001', $q$INSERT INTO public.trades(from_user,to_user,status) VALUES ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','accepted')$q$, '%row-level security%');
RESET ROLE;
REVOKE UPDATE, INSERT ON public.trades FROM authenticated;
INSERT INTO results(name, ok) SELECT 'offer still pending with only the block policy', status='pending' FROM public.trades;
SELECT pg_temp.attempt('a trade with yourself cannot exist', '00000000-0000-0000-0000-000000000001', $q$INSERT INTO public.trades(from_user,to_user) VALUES ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001')$q$, '%trades_distinct_users%');
-- PB Trade still works for the real recipient.
SET ROLE authenticated;
SELECT pg_temp.attempt('recipient accepts through the trade action', '00000000-0000-0000-0000-000000000002', $q$SELECT public.trade_action('00000000-0000-0000-0000-0000000000a1','accept')$q$, 'rows:1');
RESET ROLE;
INSERT INTO results(name, ok) SELECT 'offer accepted by the recipient', status='accepted' FROM public.trades;
SELECT n, CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END AS result, name FROM results ORDER BY n;
SELECT count(*) FILTER (WHERE ok) AS passed, count(*) FILTER (WHERE NOT ok) AS failed FROM results \gset
\if :failed
  \echo FAILED :failed
  \quit 1
\endif
\echo ALL :passed CHECKS PASSED
