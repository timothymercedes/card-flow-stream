-- Read-only. Run on the live database immediately before apply.sql; every row must say ok.
SELECT 'names are free' AS check_name, CASE WHEN NOT EXISTS (SELECT 1 FROM pg_class WHERE relnamespace='public'::regnamespace AND relname='order_staff_exceptions')
  AND NOT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('order_exception_outcome','staff_notify','order_exceptions_sweep','orders_close_staff_exceptions','staff_resolve_order_exception','order_cancellations_notify_staff'))
  THEN 'ok' ELSE 'STOP: already present' END AS result
UNION ALL SELECT 'notice step and its checks unchanged', CASE WHEN (SELECT md5(string_agg(proname||' '||md5(prosrc), E'\n' ORDER BY proname)) FROM pg_proc
  WHERE pronamespace='public'::regnamespace AND proname IN ('notify_user','notifications_validate_insert','get_notify_targets')) = :'notice_md5' THEN 'ok' ELSE 'STOP: notice step changed' END
UNION ALL SELECT 'columns the rule reads exist', CASE WHEN (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='orders'
  AND column_name IN ('status','payment_status','paid_at','shipping_due_at','shipped_at','first_scan_at','dropoff_scanned_at','shipping_status','refunded_amount','amount','listing_id','stream_id','order_number','title')) = 14 THEN 'ok' ELSE 'STOP: column missing' END;
