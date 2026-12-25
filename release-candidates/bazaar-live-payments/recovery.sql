-- PRODUCTION SWITCH-OFF for PB Bazaar real payments. Keeps every order, payment, refund and history row.
-- After this: no new real PB Bazaar order can be created, and the Owner control cannot reopen it until
-- recovery-undo.sql is run. Orders already paid still settle, ship and refund normally.
UPDATE public.bazaar_payment_release SET live_enabled = false, updated_by = NULL, updated_at = now() WHERE id = true;
INSERT INTO public.bazaar_payment_release_history(live_enabled, note, changed_by)
VALUES (false, 'Closed by recovery.sql (production switch-off)', '00000000-0000-0000-0000-000000000000');
REVOKE EXECUTE ON FUNCTION public.owner_set_bazaar_live_payments(boolean, text) FROM authenticated;
