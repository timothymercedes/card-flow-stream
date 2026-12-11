-- Production switch-off. Keeps every record. Amounts already in Amounts Owed stay owed and keep being recovered.
UPDATE public.shipping_recovery_settings SET enabled = false, updated_at = now() WHERE id;
INSERT INTO public.shipping_recovery_settings_history(enabled, environment, dispute_window_hours, changed_by)
SELECT enabled, environment, dispute_window_hours, NULL FROM public.shipping_recovery_settings WHERE id;
ALTER TABLE public.shipping_shortfall_cases DISABLE TRIGGER shipping_shortfall_case_sync_debt;
REVOKE EXECUTE ON FUNCTION public.shipping_shortfall_debts_due(), public.shipping_shortfall_sync_debt(uuid, text) FROM service_role;
REVOKE EXECUTE ON FUNCTION public.set_shipping_recovery_settings(boolean, integer) FROM authenticated;
