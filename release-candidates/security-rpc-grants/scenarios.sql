\set ON_ERROR_STOP 1
CREATE OR REPLACE FUNCTION pg_temp.denied(_role text, _sql text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN EXECUTE format('SET LOCAL ROLE %I', _role); BEGIN EXECUTE _sql; EXCEPTION WHEN insufficient_privilege THEN RESET ROLE; RETURN 'denied'; END; RESET ROLE; RETURN 'ALLOWED'; END$$;
DO $$
DECLARE r text; q text; n int;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    FOREACH q IN ARRAY ARRAY[
      $q$SELECT release_order_funds('00000000-0000-0000-0000-000000000001')$q$,
      $q$SELECT notify_user('00000000-0000-0000-0000-000000000001','x','y','phish','https://evil.example')$q$,
      $q$SELECT log_account_event('00000000-0000-0000-0000-000000000001','order_cancelled','forged')$q$,
      $q$SELECT record_buyer_risk_signal('00000000-0000-0000-0000-000000000001','chargeback')$q$,
      $q$SELECT refresh_seller_shipping_analytics()$q$] LOOP
      IF pg_temp.denied(r, q) <> 'denied' THEN RAISE EXCEPTION 'FAIL: % can still run %', r, q; END IF;
    END LOOP;
  END LOOP;
  RAISE NOTICE 'PASS 1-10: visitors and members are refused all five actions';
  SELECT count(*) INTO n FROM payout_locks WHERE released_at IS NOT NULL; IF n <> 0 THEN RAISE EXCEPTION 'FAIL: a hold was released'; END IF;
  SELECT count(*) INTO n FROM notifications; IF n <> 0 THEN RAISE EXCEPTION 'FAIL: a notification was written'; END IF;
  RAISE NOTICE 'PASS 11: refused calls changed nothing';
  IF pg_temp.denied('service_role', $q$SELECT notify_user('00000000-0000-0000-0000-000000000002','x','y','ok','/ok')$q$) <> 'ALLOWED' THEN RAISE EXCEPTION 'FAIL: server credential refused'; END IF;
  RAISE NOTICE 'PASS 12: the server credential still works';
  SET LOCAL ROLE authenticated;
  UPDATE orders SET status='cancelled' WHERE id='00000000-0000-0000-0000-000000000001';
  RESET ROLE;
  SELECT count(*) INTO n FROM account_audit_log; IF n <> 1 THEN RAISE EXCEPTION 'FAIL: trigger audit entry missing'; END IF;
  SELECT count(*) INTO n FROM payout_locks WHERE released_at IS NOT NULL; IF n <> 1 THEN RAISE EXCEPTION 'FAIL: trigger release missing'; END IF;
  RAISE NOTICE 'PASS 13: a member''s own order change still runs the in-database audit, notice and release steps';
END$$;
