-- Production switch-off. Keeps every record. Stops moving label file addresses and stops new reprint authorizations;
-- the server's own label check keeps refusing locked labels. Addresses already moved stay where only the server reads them.
ALTER TABLE public.orders DISABLE TRIGGER zzzzzz_orders_lock_label_file;
REVOKE EXECUTE ON FUNCTION public.staff_authorize_label_reprint(uuid, text) FROM authenticated;
