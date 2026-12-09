-- REVIEW CANDIDATE ONLY. Not a migration; never applied automatically and never imported by application code.
-- Vault financial privacy in the database itself (item 5).
-- Today (read-only check, Dec 8 2026) visitors and members hold the right to read EVERY column of vault_cards;
-- only the row rules limit them. After this, nobody but the owner's own function can read a money column,
-- whatever screen or request asks. Owner screens must read through my_vault_cards() before this is applied.
DO $$
DECLARE private_cols text[] := ARRAY['purchase_price','purchase_date','purchased_from','estimated_value','market_price','price','custom_price',
  'custom_price_source','graded_price','condition_prices','grade_values','price_high','price_low','price_range_high','price_range_low',
  'recent_sales_avg','last_sold_price','pricing_details','price_source','price_source_url','price_confidence','price_tier','price_is_ai',
  'price_locked','price_updated_at','last_valued_at','identification_details','match_history','ai_suggestion','confidence_score'];
  cols text;
BEGIN
  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position) INTO cols FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'vault_cards' AND column_name <> ALL (private_cols);
  EXECUTE 'REVOKE SELECT ON public.vault_cards FROM PUBLIC, anon, authenticated';
  EXECUTE format('GRANT SELECT (%s) ON public.vault_cards TO anon, authenticated', cols);
END $$;

CREATE FUNCTION public.my_vault_cards() RETURNS SETOF public.vault_cards
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT c.* FROM public.vault_cards c WHERE c.user_id = (SELECT auth.uid()) $$;
REVOKE ALL ON FUNCTION public.my_vault_cards() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_vault_cards() TO authenticated, service_role;
