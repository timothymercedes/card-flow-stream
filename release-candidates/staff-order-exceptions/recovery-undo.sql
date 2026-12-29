ALTER TABLE public.orders ENABLE TRIGGER zy_orders_close_staff_exceptions;
ALTER TABLE public.order_cancellations ENABLE TRIGGER trg_cancellations_notify_staff;
GRANT EXECUTE ON FUNCTION public.order_exceptions_sweep() TO service_role;
GRANT EXECUTE ON FUNCTION public.staff_resolve_order_exception(uuid, text) TO authenticated;
