-- Two-user live sale rehearsal: READ-ONLY readiness check. Changes nothing. Run as one query.
-- Every row must say READY before the rehearsal starts; the last rows are the counts to write down.
SELECT * FROM (VALUES
  ('1 bidding works: show-row trigger no longer names removed fields',
     CASE WHEN (SELECT prosrc ILIKE '%cf_live_input_id%' FROM pg_proc WHERE oid = to_regprocedure('public.live_streams_restrict_bidder_update()')) THEN 'BLOCKED — auction change set not applied' ELSE 'READY' END),
  ('2 settlement fixes applied (orders.auction_round exists)',
     CASE WHEN EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='orders' AND column_name='auction_round') THEN 'READY' ELSE 'BLOCKED — auction change set not applied' END),
  ('3 safe cancel routine applied',
     CASE WHEN to_regprocedure('public.cancel_unstarted_stream(uuid)') IS NOT NULL THEN 'READY' ELSE 'BLOCKED — auction change set not applied' END),
  ('4 sale-evidence storage is private',
     CASE WHEN (SELECT public FROM storage.buckets WHERE id='sale-evidence') = false THEN 'READY' ELSE 'STOP — storage is public or missing' END),
  ('5 evidence tables present',
     CASE WHEN (SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('live_sale_evidence','live_sale_evidence_orders','live_sale_evidence_config','live_sale_evidence_audit','live_sale_evidence_holds')) = 5 THEN 'READY' ELSE 'STOP — evidence tables missing' END),
  ('6 evidence settings (retention and alerts must be OFF — read the values)', (SELECT row_to_json(c)::text FROM public.live_sale_evidence_config c LIMIT 1)),
  ('7 no other show is live or paused right now', CASE WHEN (SELECT count(*) FROM public.live_streams WHERE status IN ('live','paused')) = 0 THEN 'READY' ELSE 'CHECK — ' || (SELECT count(*) FROM public.live_streams WHERE status IN ('live','paused')) || ' show(s) marked live/paused' END),
  ('count: orders', (SELECT count(*)::text FROM public.orders)),
  ('count: evidence items', (SELECT count(*)::text FROM public.live_sale_evidence)),
  ('count: evidence-to-order links', (SELECT count(*)::text FROM public.live_sale_evidence_orders)),
  ('count: files in sale-evidence storage', (SELECT count(*)::text FROM storage.objects WHERE bucket_id='sale-evidence'))
) AS t(check_name, result);
