-- Switch-off for prevent.sql. Keeps every lock and every release already made.
DROP TRIGGER IF EXISTS zz_orders_release_settled_locks ON public.orders;
DROP FUNCTION IF EXISTS public.orders_release_settled_locks();
