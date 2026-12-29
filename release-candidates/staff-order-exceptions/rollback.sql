-- Rehearsal only: removes the table. Refuses to run once any case exists; in production use recovery.sql.
DO $$ BEGIN IF EXISTS (SELECT 1 FROM public.order_staff_exceptions) THEN RAISE EXCEPTION 'Cases exist: use recovery.sql, which keeps them'; END IF; END $$;
DROP TRIGGER trg_cancellations_notify_staff ON public.order_cancellations;
DROP TRIGGER zy_orders_close_staff_exceptions ON public.orders;
DROP FUNCTION public.order_cancellations_notify_staff();
DROP FUNCTION public.staff_resolve_order_exception(uuid, text);
DROP FUNCTION public.orders_close_staff_exceptions();
DROP FUNCTION public.order_exceptions_sweep();
DROP FUNCTION public.staff_notify(text[], text, text, uuid[]);
DROP FUNCTION public.order_exception_outcome(text, timestamptz, public.orders);
DROP TABLE public.order_staff_exceptions;
