-- Replace recursive ownership checks with direct checks. Existing OLD/NEW guards remain unchanged.
-- No records, grants, financial rules, carrier workflows or other security policies are changed.
DROP POLICY "Buyers update shipping fields only" ON public.orders;
CREATE POLICY "Buyers update shipping fields only" ON public.orders FOR UPDATE TO authenticated
  USING (auth.uid()=buyer_id) WITH CHECK (auth.uid()=buyer_id);
DROP POLICY "Sellers update orders" ON public.orders;
CREATE POLICY "Sellers update orders" ON public.orders FOR UPDATE TO authenticated
  USING (auth.uid()=seller_id) WITH CHECK (auth.uid()=seller_id);
