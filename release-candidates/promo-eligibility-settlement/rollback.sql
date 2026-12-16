-- Undoes drizzle/migrations/0201-0203 (launch promotion eligibility and paid settlement). Run only with Owner approval.
-- Keeps every enrollment, usage and history record and the added columns. Amounts still only held are given back first,
-- because the previous rules know nothing about holds.
UPDATE public.promotion_order_usage SET status = 'released', reason = 'rules_rolled_back', updated_at = now() WHERE status = 'reserved';
UPDATE public.promotion_enrollments SET reserved_cents = 0 WHERE reserved_cents <> 0;
DROP TRIGGER IF EXISTS orders_finalize_intro_promo ON public.orders;
DROP TRIGGER IF EXISTS commission_allocation_release_intro_promo ON public.seller_commission_allocations;
DROP TRIGGER IF EXISTS account_link_review_sync_promotion ON public.account_link_reviews;
DROP TRIGGER IF EXISTS promotion_enrollments_activation_gate ON public.promotion_enrollments;
DROP TRIGGER IF EXISTS orders_return_intro_promo ON public.orders;
\i previous-functions.sql
CREATE TRIGGER orders_return_intro_promo AFTER UPDATE OF payment_status, refunded_at, status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.return_intro_promo_allowance();
DROP FUNCTION IF EXISTS public.orders_finalize_intro_promo();
DROP FUNCTION IF EXISTS public.commission_allocation_release_intro_promo();
DROP FUNCTION IF EXISTS public.account_link_review_sync_promotion();
DROP FUNCTION IF EXISTS public.promotion_enrollments_activation_gate();
DROP FUNCTION IF EXISTS public.intro_promo_finalize(uuid, timestamptz);
DROP FUNCTION IF EXISTS public.intro_promo_release_reservation(uuid, text);
DROP FUNCTION IF EXISTS public.intro_promo_link_account(uuid, uuid, text);
DROP FUNCTION IF EXISTS public.intro_promo_eligibility(uuid, uuid[]);
