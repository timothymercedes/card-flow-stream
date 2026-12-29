-- Restores the three original UPDATE rules exactly and removes the two helpers; changes no records.
-- It also restores the known save failure, so it is emergency recovery only.
DROP POLICY "Buyers update shipping fields only" ON public.orders;
DROP POLICY "Sellers update orders" ON public.orders;
DROP POLICY "Sellers set shipment verification" ON public.orders;
CREATE POLICY "Buyers update shipping fields only" ON public.orders AS PERMISSIVE FOR UPDATE TO authenticated USING ((auth.uid() = buyer_id)) WITH CHECK (((auth.uid() = buyer_id) AND (payment_status = ( SELECT o2.payment_status
   FROM orders o2
  WHERE (o2.id = orders.id))) AND (NOT (paid_at IS DISTINCT FROM ( SELECT o2.paid_at
   FROM orders o2
  WHERE (o2.id = orders.id)))) AND (amount = ( SELECT o2.amount
   FROM orders o2
  WHERE (o2.id = orders.id))) AND (seller_id = ( SELECT o2.seller_id
   FROM orders o2
  WHERE (o2.id = orders.id))) AND (status = ( SELECT o2.status
   FROM orders o2
  WHERE (o2.id = orders.id)))));
CREATE POLICY "Sellers set shipment verification" ON public.orders AS PERMISSIVE FOR UPDATE TO authenticated USING ((auth.uid() = seller_id)) WITH CHECK ((auth.uid() = seller_id));
CREATE POLICY "Sellers update orders" ON public.orders AS PERMISSIVE FOR UPDATE TO authenticated USING ((auth.uid() = seller_id)) WITH CHECK (((auth.uid() = seller_id) AND (seller_id = ( SELECT o.seller_id
   FROM orders o
  WHERE (o.id = orders.id))) AND (buyer_id = ( SELECT o.buyer_id
   FROM orders o
  WHERE (o.id = orders.id))) AND (amount = ( SELECT o.amount
   FROM orders o
  WHERE (o.id = orders.id))) AND (COALESCE(commission_rate, ('-1'::integer)::numeric) = COALESCE(( SELECT o.commission_rate
   FROM orders o
  WHERE (o.id = orders.id)), ('-1'::integer)::numeric)) AND (COALESCE(commission_amount, ('-1'::integer)::numeric) = COALESCE(( SELECT o.commission_amount
   FROM orders o
  WHERE (o.id = orders.id)), ('-1'::integer)::numeric)) AND (COALESCE(seller_payout_amount, ('-1'::integer)::numeric) = COALESCE(( SELECT o.seller_payout_amount
   FROM orders o
  WHERE (o.id = orders.id)), ('-1'::integer)::numeric)) AND (COALESCE(refunded_amount, ('-1'::integer)::numeric) = COALESCE(( SELECT o.refunded_amount
   FROM orders o
  WHERE (o.id = orders.id)), ('-1'::integer)::numeric)) AND (COALESCE(stripe_charge_id, ''::text) = COALESCE(( SELECT o.stripe_charge_id
   FROM orders o
  WHERE (o.id = orders.id)), ''::text)) AND (COALESCE(payment_status, ''::text) = COALESCE(( SELECT o.payment_status
   FROM orders o
  WHERE (o.id = orders.id)), ''::text))));
DROP FUNCTION public.orders_seller_update_keeps(public.orders);
DROP FUNCTION public.orders_buyer_update_keeps(public.orders);
