ALTER TABLE public.orders ENABLE TRIGGER zzzzzz_orders_lock_label_file;
GRANT EXECUTE ON FUNCTION public.staff_authorize_label_reprint(uuid, text) TO authenticated;
