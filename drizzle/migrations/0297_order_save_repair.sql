-- order-policy-repair: sellers and buyers can save permitted order changes again.
-- Cause: the two UPDATE rules below re-read public.orders inside themselves. Since the read rule on orders was rewritten
-- with (SELECT auth.uid()) (team_testing_consolidation), that inner read needs its own rule expansion and PostgreSQL
-- refuses every browser update of orders with "infinite recursion detected in policy for relation orders".
-- Repair: the same comparisons with the stored row are made by two helper functions that read the stored row once,
-- outside the rule system. Every value the old rules pinned stays pinned, for every account including staff who are
-- the buyer or seller. No record, grant, trigger, read rule or other table changes.
CREATE OR REPLACE FUNCTION public.orders_seller_update_keeps(_new public.orders) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.id = _new.id
      AND o.seller_id = auth.uid()
      AND _new.seller_id = o.seller_id
      AND _new.buyer_id = o.buyer_id
      AND _new.amount = o.amount
      AND COALESCE(_new.commission_rate, -1) = COALESCE(o.commission_rate, -1)
      AND COALESCE(_new.commission_amount, -1) = COALESCE(o.commission_amount, -1)
      AND COALESCE(_new.seller_payout_amount, -1) = COALESCE(o.seller_payout_amount, -1)
      AND COALESCE(_new.refunded_amount, -1) = COALESCE(o.refunded_amount, -1)
      AND COALESCE(_new.stripe_charge_id, '') = COALESCE(o.stripe_charge_id, '')
      AND COALESCE(_new.payment_status, '') = COALESCE(o.payment_status, ''))
$$;
CREATE OR REPLACE FUNCTION public.orders_buyer_update_keeps(_new public.orders) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.id = _new.id
      AND o.buyer_id = auth.uid()
      AND _new.payment_status = o.payment_status
      AND NOT (_new.paid_at IS DISTINCT FROM o.paid_at)
      AND _new.amount = o.amount
      AND _new.seller_id = o.seller_id
      AND _new.status = o.status)
$$;
-- The helpers answer only about the caller's own order, so they tell nobody anything about another member's order.
REVOKE ALL ON FUNCTION public.orders_seller_update_keeps(public.orders) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.orders_buyer_update_keeps(public.orders) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.orders_seller_update_keeps(public.orders) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.orders_buyer_update_keeps(public.orders) TO authenticated, service_role;

DROP POLICY "Buyers update shipping fields only" ON public.orders;
CREATE POLICY "Buyers update shipping fields only" ON public.orders AS PERMISSIVE FOR UPDATE TO authenticated
  USING (auth.uid() = buyer_id)
  WITH CHECK (auth.uid() = buyer_id AND public.orders_buyer_update_keeps(orders));
DROP POLICY "Sellers update orders" ON public.orders;
CREATE POLICY "Sellers update orders" ON public.orders AS PERMISSIVE FOR UPDATE TO authenticated
  USING (auth.uid() = seller_id)
  WITH CHECK (auth.uid() = seller_id AND public.orders_seller_update_keeps(orders));
-- This third rule allowed any seller change by itself, which made the pinned values above meaningless for sellers
-- (permissive rules are joined with OR). It is tightened to the same check; what sellers may change is unchanged
-- because the existing order guards already refuse every pinned value.
DROP POLICY "Sellers set shipment verification" ON public.orders;
CREATE POLICY "Sellers set shipment verification" ON public.orders AS PERMISSIVE FOR UPDATE TO authenticated
  USING (auth.uid() = seller_id)
  WITH CHECK (auth.uid() = seller_id AND public.orders_seller_update_keeps(orders));
