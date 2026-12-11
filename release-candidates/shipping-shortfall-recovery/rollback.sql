-- Rehearsal only. Refuses to run once any record exists (production undo is recovery.sql, which keeps records).
DO $$ BEGIN
  IF current_setting('rehearsal.allow_destroy', true) IS DISTINCT FROM 'yes'
     AND (EXISTS (SELECT 1 FROM public.shipping_shortfall_debt_events) OR EXISTS (SELECT 1 FROM public.seller_earnings_credits) OR EXISTS (SELECT 1 FROM public.seller_shipping_holds) OR EXISTS (SELECT 1 FROM public.seller_debts WHERE idempotency_key LIKE 'shipfall:%')) THEN
    RAISE EXCEPTION 'shipping recovery records exist; use recovery.sql';
  END IF; END $$;
DROP TRIGGER IF EXISTS shipping_shortfall_case_sync_debt ON public.shipping_shortfall_cases;
DROP FUNCTION IF EXISTS public.shipping_shortfall_case_sync_debt(), public.shipping_shortfall_debts_due(), public.shipping_shortfall_debt_recovered(uuid, bigint, text),
  public.shipping_shortfall_sync_debt(uuid, text), public.set_shipping_recovery_settings(boolean, integer);
DROP FUNCTION IF EXISTS public.seller_earnings_credits_apply(uuid, uuid, text), public.shipping_shortfall_hold_take(uuid, bigint, uuid, text);
DROP TABLE IF EXISTS public.seller_shipping_holds;
DROP TABLE IF EXISTS public.seller_earnings_credit_uses, public.seller_earnings_credits;
DROP TABLE IF EXISTS public.shipping_shortfall_debt_events, public.shipping_recovery_settings_history, public.shipping_recovery_settings;
DROP FUNCTION IF EXISTS public.shipping_recovery_records_permanent();
