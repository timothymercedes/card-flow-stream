-- The functions this change replaces must be byte-identical to the ones live in the shared database (checked Dec 1, 2026).
DO $$ DECLARE r record; BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('allocate_payout_to_orders','d668b44023bb5cc23be91ef5c859718a'),
    ('orders_guard_payout_fields','91d32d0827c8db06f510878796d442f9'),
    ('screen_new_seller_delivery','9b5ae22acf4c23f495b36b0d509b1e36'),
    ('seller_payout_breakdown','49cae50398ca3cbc5c31011d12ef3741')) v(n,m)
  LOOP
    IF (SELECT md5(prosrc) FROM pg_proc WHERE proname = r.n) IS DISTINCT FROM r.m THEN
      RAISE EXCEPTION 'FAIL: base % differs from live', r.n; END IF;
    RAISE NOTICE 'PASS: base % matches live', r.n;
  END LOOP;
END $$;
