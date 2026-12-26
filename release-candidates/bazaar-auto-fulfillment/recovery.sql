-- PRODUCTION SWITCH-OFF for PB Bazaar automatic supplier fulfillment. Keeps every supplier order, payment,
-- exception and history row. After this: nothing is claimed, placed or paid automatically, and the Owner controls
-- cannot switch it back on until recovery-undo.sql is run. Paid orders go back to manual approval; supplier orders
-- already paid can still be marked shipped and delivered by the server or by staff.
UPDATE public.bazaar_fulfillment_control SET auto_enabled = false, paused = true, updated_by = NULL, updated_at = now() WHERE id = true;
UPDATE public.bazaar_supplier_automation SET auto_order = false, auto_pay = false, updated_by = NULL, updated_at = now() WHERE supplier_id IS NOT NULL;
INSERT INTO public.bazaar_fulfillment_control_history(action, snapshot, note, changed_by)
SELECT 'recovery', to_jsonb(c), 'Switched off by recovery.sql (production switch-off)', '00000000-0000-0000-0000-000000000000' FROM public.bazaar_fulfillment_control c WHERE c.id = true;
REVOKE EXECUTE ON FUNCTION public.owner_set_bazaar_fulfillment(boolean, integer, integer, integer, integer, text) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.owner_set_bazaar_supplier_automation(uuid, boolean, boolean, text) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.bazaar_auto_claim(uuid) FROM service_role;
REVOKE EXECUTE ON FUNCTION public.bazaar_auto_reserve_payment(uuid, integer, text) FROM service_role;
-- The six-rule Owner step added by bazaar-fulfillment-limits (when it is applied).
DO $$ BEGIN IF to_regprocedure('public.owner_set_bazaar_fulfillment_limits(boolean, integer, integer, integer, integer, integer, integer, text)') IS NOT NULL THEN
  REVOKE EXECUTE ON FUNCTION public.owner_set_bazaar_fulfillment_limits(boolean, integer, integer, integer, integer, integer, integer, text) FROM authenticated; END IF; END $$;
