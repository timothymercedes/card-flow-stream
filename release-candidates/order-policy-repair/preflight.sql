-- Read-only. Run on the live database immediately before apply.sql; every row must say ok.
SELECT 'three UPDATE rules on orders, unchanged since Dec 29 2026' AS check_name,
  CASE WHEN (SELECT md5(string_agg(policyname||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''), '#' ORDER BY policyname)) FROM pg_policies
             WHERE schemaname='public' AND tablename='orders' AND cmd='UPDATE') = :'update_rules_md5' THEN 'ok' ELSE 'STOP: rules changed' END AS result
UNION ALL SELECT 'read rules on orders unchanged',
  CASE WHEN (SELECT md5(string_agg(policyname||'|'||coalesce(qual,''), '#' ORDER BY policyname)) FROM pg_policies
             WHERE schemaname='public' AND tablename='orders' AND cmd='SELECT') = :'select_rules_md5' THEN 'ok' ELSE 'STOP: rules changed' END
UNION ALL SELECT 'order guards unchanged',
  CASE WHEN (SELECT md5(string_agg(proname||' '||md5(prosrc), E'\n' ORDER BY proname)) FROM pg_proc WHERE pronamespace='public'::regnamespace
             AND proname IN ('orders_restrict_client_update','orders_seller_outcome_guard','orders_guard_payout_fields','orders_protect_payout_release','orders_shipping_snapshot_locked','orders_check_tracking_number','orders_guard_client_insert','orders_auction_round_guard')) = :'guards_md5' THEN 'ok' ELSE 'STOP: guards changed' END
UNION ALL SELECT 'helper names are free',
  CASE WHEN NOT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('orders_seller_update_keeps','orders_buyer_update_keeps')) THEN 'ok' ELSE 'STOP: already present' END
UNION ALL SELECT 'orders does not force row security on its owner',
  CASE WHEN NOT (SELECT relforcerowsecurity FROM pg_class WHERE oid='public.orders'::regclass) THEN 'ok' ELSE 'STOP: helper would be filtered' END;
