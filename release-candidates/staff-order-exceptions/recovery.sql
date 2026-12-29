-- Production switch-off: keeps every case and its history. Stops new cases, automatic closing, staff notices and manual resolving.
ALTER TABLE public.orders DISABLE TRIGGER zy_orders_close_staff_exceptions;
ALTER TABLE public.order_cancellations DISABLE TRIGGER trg_cancellations_notify_staff;
REVOKE EXECUTE ON FUNCTION public.order_exceptions_sweep() FROM service_role;
REVOKE EXECUTE ON FUNCTION public.staff_resolve_order_exception(uuid, text) FROM authenticated;
