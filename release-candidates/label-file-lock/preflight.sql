-- Read-only. Run on the live database immediately before apply.sql; every row must say ok.
SELECT 'names are free' AS check_name, CASE WHEN NOT EXISTS (SELECT 1 FROM pg_class WHERE relnamespace='public'::regnamespace AND relname IN ('order_label_files','order_label_reprints'))
  AND NOT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('order_label_locked','orders_lock_label_file','staff_authorize_label_reprint'))
  THEN 'ok' ELSE 'STOP: already present' END AS result
UNION ALL SELECT 'columns the rule reads exist', CASE WHEN (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='orders'
  AND column_name IN ('label_url','dropoff_scanned_at','prep_status','envelope_mailed_at','first_scan_at','shipped_at','carrier_delivered_at','status','shipping_status','payment_status','seller_id','buyer_id','order_number')) = 13 THEN 'ok' ELSE 'STOP: column missing' END
UNION ALL SELECT 'staff helpers exist', CASE WHEN (SELECT count(DISTINCT proname) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('has_role','staff_code_unlocked','notify_user')) = 3 THEN 'ok' ELSE 'STOP: helper missing' END
UNION ALL SELECT 'no later before-save step on orders', CASE WHEN NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.orders'::regclass AND NOT tgisinternal AND (tgtype & 2) = 2 AND (tgtype & 16) = 16 AND tgname > 'zzzzzz_orders_lock_label_file') THEN 'ok' ELSE 'STOP: a later step would see the change' END
UNION ALL SELECT 'no existing order needs moving', CASE WHEN NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.label_url IS NOT NULL) THEN 'ok' ELSE 'note: existing labels move at their next save only' END;
