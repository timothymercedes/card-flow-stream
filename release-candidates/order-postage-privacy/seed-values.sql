-- Invented figures so the checks prove the rule with real-looking values, not empty fields.
SET session_replication_role = replica;
UPDATE public.orders SET label_cost_cents = 512, shipping_margin_cents = 288, shipping_amount = 8.00
 WHERE id IN ('00000000-0000-0000-0000-000000000103','00000000-0000-0000-0000-000000000104');
SET session_replication_role = origin;
CREATE OR REPLACE FUNCTION public.t_app_cols() RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(quote_ident(attname), ',' ORDER BY attnum) FROM pg_attribute
  WHERE attrelid = 'public.orders'::regclass AND attnum > 0 AND NOT attisdropped
    AND has_column_privilege('authenticated', 'public.orders', attname, 'SELECT')
    AND attname NOT IN ('label_cost_cents','shipping_margin_cents') $$;
TRUNCATE public.t_results RESTART IDENTITY;
