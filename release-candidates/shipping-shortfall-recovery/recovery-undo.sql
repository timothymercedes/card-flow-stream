-- Reverses recovery.sql. Recovery stays off until the Owner switches it on again.
ALTER TABLE public.shipping_shortfall_cases ENABLE TRIGGER shipping_shortfall_case_sync_debt;
GRANT EXECUTE ON FUNCTION public.shipping_shortfall_debts_due(), public.shipping_shortfall_sync_debt(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.set_shipping_recovery_settings(boolean, integer) TO authenticated;
