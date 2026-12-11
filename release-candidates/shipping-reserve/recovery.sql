-- Production switch-off. Keeps every record, including withdrawals already requested or completed.
UPDATE public.shipping_reserve_settings SET withdrawals_enabled = false, updated_at = now() WHERE id;
INSERT INTO public.shipping_reserve_settings_history(withdrawals_enabled, changed_by) VALUES (false, NULL);
REVOKE EXECUTE ON FUNCTION public.request_shipping_reserve_withdrawal(bigint, text, text), public.set_shipping_reserve_withdrawals(boolean) FROM authenticated;
