-- Rehearsal-only: a fingerprint of every row in every table that holds customer activity or money records.
CREATE OR REPLACE FUNCTION public.rec_fp() RETURNS TABLE(t text, n bigint, h text) LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $f$
DECLARE _t text;
BEGIN
  FOREACH _t IN ARRAY ARRAY['offers','offer_history','vault_offers','vault_offer_items','vault_offer_settings','vault_card_hearts','vault_heart_notices','protection_reserve_ledger','protection_reserve_settings','protection_reserve_settings_history','payment_recovery_cases','payment_recovery_events','vault_restore_cases','orders','vault_cards','listings','listing_bids','trade_items','trades','platform_revenue','notifications'] LOOP
    RETURN QUERY EXECUTE format('SELECT %L::text, count(*), md5(coalesce(string_agg(x::text, ''|'' ORDER BY x::text), '''')) FROM public.%I x', _t, _t);
  END LOOP;
END $f$;
GRANT EXECUTE ON FUNCTION public.rec_fp() TO service_role, authenticated;
DROP TABLE IF EXISTS public.rec_before; CREATE TABLE public.rec_before AS SELECT * FROM public.rec_fp();
GRANT SELECT ON public.rec_before TO service_role, authenticated;
