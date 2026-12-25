-- REHEARSAL ONLY. Returns the database to the state before schema.sql. It refuses to run once a real PB Bazaar
-- order exists, because customer and money records must never be deleted: use recovery.sql in production.
-- Stop at the first refusal: without this, psql would carry on to the DROP lines after the check below refused.
\set ON_ERROR_STOP on
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.bazaar_orders WHERE environment = 'live') THEN
    RAISE EXCEPTION 'Real PB Bazaar orders exist. Use recovery.sql; this rollback is for rehearsals only.';
  END IF;
END $$;
DROP TRIGGER bazaar_orders_environment_guard ON public.bazaar_orders;
DROP FUNCTION public.bazaar_orders_environment_guard();
ALTER TABLE public.bazaar_orders DROP CONSTRAINT bazaar_orders_environment_check;
ALTER TABLE public.bazaar_orders ADD CONSTRAINT bazaar_orders_environment_check CHECK (environment = 'sandbox');
DROP FUNCTION public.owner_set_bazaar_live_payments(boolean, text);
DROP FUNCTION public.owner_bazaar_payment_release();
DROP FUNCTION public.bazaar_live_payments_enabled();
DROP TABLE public.bazaar_payment_release_history;
DROP FUNCTION public.bazaar_payment_release_history_locked();
DROP TABLE public.bazaar_payment_release;
\i base-nexus.sql
