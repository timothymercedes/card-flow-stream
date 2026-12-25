-- REHEARSAL ONLY. Returns the database to the state before schema.sql. It refuses to run once any supplier order,
-- payment, exception, check or settings change exists, because money and order records must never be deleted:
-- use recovery.sql in production.
\set ON_ERROR_STOP on
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.bazaar_supplier_orders) OR EXISTS (SELECT 1 FROM public.bazaar_supplier_payments) OR EXISTS (SELECT 1 FROM public.bazaar_fulfillment_exceptions)
     OR EXISTS (SELECT 1 FROM public.bazaar_fulfillment_control_history) OR EXISTS (SELECT 1 FROM public.bazaar_supplier_capability_checks) THEN
    RAISE EXCEPTION 'Fulfillment records exist. Use recovery.sql; this rollback is for rehearsals only.';
  END IF;
END $$;
DROP FUNCTION public.owner_resolve_bazaar_exception(bigint, text, boolean);
DROP FUNCTION public.owner_set_bazaar_supplier_automation(uuid, boolean, boolean, text);
DROP FUNCTION public.owner_pause_bazaar_fulfillment(boolean, text);
DROP FUNCTION public.owner_set_bazaar_fulfillment(boolean, integer, integer, integer, integer, text);
DROP FUNCTION public.owner_bazaar_fulfillment();
DROP FUNCTION public.bazaar_auto_exception(uuid, text, text);
DROP FUNCTION public.bazaar_auto_wait(uuid, integer);
DROP FUNCTION public.bazaar_auto_attempt_failed(uuid, text, integer);
DROP FUNCTION public.bazaar_auto_delivered(uuid);
DROP FUNCTION public.bazaar_auto_shipped(uuid, text, text);
DROP FUNCTION public.bazaar_auto_payment_refused(uuid, text, text);
DROP FUNCTION public.bazaar_auto_payment_confirmed(uuid);
DROP FUNCTION public.bazaar_auto_reserve_payment(uuid, integer, text);
DROP FUNCTION public.bazaar_auto_placed(uuid, text, text);
DROP FUNCTION public.bazaar_auto_begin_place(uuid);
DROP FUNCTION public.bazaar_auto_claim(uuid);
DROP FUNCTION public.bazaar_record_supplier_capability(uuid, boolean, boolean, integer, text);
DROP FUNCTION public.bazaar_fulfillment_running();
DROP FUNCTION public.bazaar_auto_order_open(uuid);
DROP FUNCTION public.bazaar_supplier_capability(uuid);
DROP FUNCTION public.bazaar_fulfillment_note_exception(uuid, uuid, text, text, boolean);
DROP TABLE public.bazaar_fulfillment_exceptions;
DROP TABLE public.bazaar_supplier_payments;
DROP TABLE public.bazaar_supplier_orders;
DROP TABLE public.bazaar_supplier_capability_checks;
DROP TABLE public.bazaar_supplier_automation;
DROP TABLE public.bazaar_fulfillment_control_history;
DROP TABLE public.bazaar_fulfillment_control;
DROP FUNCTION public.bazaar_fulfillment_history_locked();
