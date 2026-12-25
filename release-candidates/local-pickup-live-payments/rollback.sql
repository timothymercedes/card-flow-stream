-- REHEARSAL ONLY. Returns the database to the state before schema.sql. It refuses to run once a real pickup checkout
-- or a real ID check exists, because customer, identity and money records must never be deleted: use recovery.sql in production.
-- Stop at the first refusal: without this, psql would carry on to the DROP lines after the check below refused.
\set ON_ERROR_STOP on
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.pickup_checkouts WHERE environment = 'live') OR EXISTS (SELECT 1 FROM public.pickup_identity_checks WHERE environment = 'live') THEN
    RAISE EXCEPTION 'Real pickup payments or ID checks exist. Use recovery.sql; this rollback is for rehearsals only.';
  END IF;
END $$;
DROP TRIGGER pickup_checkouts_environment_guard ON public.pickup_checkouts;
DROP FUNCTION public.pickup_checkouts_environment_guard();
DROP FUNCTION public.pickup_identity_check_finish(text, text, date, text);
DROP FUNCTION public.pickup_identity_check_attach(uuid, text);
DROP FUNCTION public.pickup_identity_check_start(uuid, text);
DROP FUNCTION public.pickup_identity_check_kind_allowed(text);
DROP FUNCTION public.owner_set_pickup_id_check_limit(integer, text);
DROP FUNCTION public.owner_set_pickup_release(text, boolean, text);
DROP FUNCTION public.owner_pickup_payment_release();
DROP TABLE public.pickup_identity_checks;
DROP TABLE public.pickup_payment_release_history;
DROP FUNCTION public.pickup_payment_release_history_locked();
\i base-live-functions.sql
DROP FUNCTION public.pickup_paid_id_checks_enabled();
DROP FUNCTION public.pickup_live_payments_enabled();
DROP TABLE public.pickup_payment_release;
