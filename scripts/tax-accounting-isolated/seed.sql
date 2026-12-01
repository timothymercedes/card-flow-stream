CREATE FUNCTION public.t(_name text, _ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF _ok IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: %', _name; END IF; RAISE NOTICE 'PASS: %', _name; END $$;
CREATE FUNCTION public.denied(_sql text, _like text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN EXECUTE _sql; RETURN false; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM ILIKE '%' || _like || '%'; END $$;
GRANT EXECUTE ON FUNCTION public.t(text, boolean), public.denied(text, text) TO anon, authenticated, service_role;
CREATE FUNCTION public.ledger_fingerprint() RETURNS text LANGUAGE sql AS
  $$ SELECT count(*) || ':' || md5(string_agg(pr::text, '|' ORDER BY id)) FROM public.platform_revenue pr $$;
INSERT INTO public.listings VALUES ('10000000-0000-4000-8000-000000000001','marketplace'), ('10000000-0000-4000-8000-000000000002','pb_store');
INSERT INTO public.orders (id, listing_id, stream_id, tax_cents, payment_status) VALUES
  ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',NULL,800,'paid'),
  ('20000000-0000-4000-8000-000000000002',NULL,'30000000-0000-4000-8000-000000000001',300,'paid'),
  ('20000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000002',NULL,150,'paid');
INSERT INTO public.platform_revenue (created_at, kind, amount_cents, order_id) VALUES
  ('2026-11-10','marketplace_commission',1000,'20000000-0000-4000-8000-000000000001'),
  ('2026-11-20','marketplace_commission', 500,'20000000-0000-4000-8000-000000000002'),
  ('2026-11-20','refund_loss',          -200,NULL),
  ('2026-11-10','sales_tax_collected',   800,'20000000-0000-4000-8000-000000000001'),
  ('2026-11-20','sales_tax_collected',   300,'20000000-0000-4000-8000-000000000002'),
  ('2026-11-20','sales_tax_collected',   150,'20000000-0000-4000-8000-000000000003'),
  ('2026-11-25','sales_tax_refund',     -300,'20000000-0000-4000-8000-000000000002'),
  ('2026-10-01','sales_tax_collected',    60,NULL);
INSERT INTO public.bazaar_orders (status, environment, tax_cents, paid_at) VALUES
  ('awaiting_fulfillment_approval','sandbox',143,'2026-11-12'), ('fulfillment_authorized','sandbox',71,'2026-11-13'),
  ('canceled','sandbox',99,'2026-11-14'), ('pending_payment','sandbox',50,NULL);
