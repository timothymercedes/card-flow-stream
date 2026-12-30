\set ON_ERROR_STOP on
DO $$
BEGIN
  IF to_regclass('public.order_returns') IS NOT NULL THEN RAISE EXCEPTION 'order_returns already exists; stop and review'; END IF;
  IF to_regclass('public.orders') IS NULL OR to_regclass('public.order_pickup_details') IS NULL OR to_regprocedure('public.staff_code_unlocked()') IS NULL OR to_regprocedure('public.staff_notify(text[],text,text,uuid[])') IS NULL THEN
    RAISE EXCEPTION 'Required reviewed order/staff functions are not installed';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.orders'::regclass AND attname IN ('carrier_delivered_at','delivered_at','buyer_received_at','shipping_status','payment_status') AND NOT attisdropped GROUP BY attrelid HAVING count(*)=5) THEN
    RAISE EXCEPTION 'The expected order delivery columns are not installed';
  END IF;
END $$;
SELECT 'preflight ok: return names are free and the reviewed order/staff prerequisites exist' AS result;
