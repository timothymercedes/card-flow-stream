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
CREATE POLICY "Order participants view" ON public.orders AS PERMISSIVE FOR SELECT TO authenticated USING ((((( SELECT auth.uid() AS uid) = buyer_id) OR (( SELECT auth.uid() AS uid) = seller_id)) AND ( SELECT security_actor_active() AS security_actor_active)));
CREATE POLICY "Admins view all orders" ON public.orders AS PERMISSIVE FOR SELECT TO authenticated USING (((has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'owner'::app_role)) AND staff_code_unlocked()));
