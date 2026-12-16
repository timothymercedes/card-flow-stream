-- Removes the once-per-seller database rules added by drizzle/migrations/0200_promotion_once_per_seller.sql.
-- Keeps every enrollment, usage and history record. Run only with Owner approval.
DROP TRIGGER IF EXISTS promotion_enrollments_once_per_seller_ins ON public.promotion_enrollments;
DROP TRIGGER IF EXISTS promotion_enrollments_once_per_seller_upd ON public.promotion_enrollments;
DROP TRIGGER IF EXISTS promotion_enrollments_no_restart_upd ON public.promotion_enrollments;
DROP TRIGGER IF EXISTS promotion_enrollments_no_restart_del ON public.promotion_enrollments;
DROP FUNCTION IF EXISTS public.promotion_enrollments_once_per_seller();
DROP FUNCTION IF EXISTS public.promotion_enrollments_no_restart();
DROP INDEX IF EXISTS public.promotion_enrollments_one_per_seller;
