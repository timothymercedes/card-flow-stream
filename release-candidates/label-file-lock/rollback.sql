-- Rehearsal only: full removal. Refuses while any record exists; on production use recovery.sql, which keeps them.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.order_label_files) OR EXISTS (SELECT 1 FROM public.order_label_reprints) THEN
    RAISE EXCEPTION 'records exist: use recovery.sql';
  END IF;
END $$;
DROP TRIGGER zzzzzz_orders_lock_label_file ON public.orders;
DROP FUNCTION public.staff_authorize_label_reprint(uuid, text);
DROP FUNCTION public.orders_lock_label_file();
DROP FUNCTION public.order_label_locked(public.orders);
DROP TABLE public.order_label_reprints;
DROP TABLE public.order_label_files;
