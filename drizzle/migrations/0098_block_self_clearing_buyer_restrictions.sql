DROP POLICY IF EXISTS "staff write restrictions" ON public.buyer_restrictions;
CREATE POLICY "staff write restrictions" ON public.buyer_restrictions
FOR ALL TO authenticated
USING ((public.has_role(auth.uid(), 'admin'::app_role) OR public.has_role(auth.uid(), 'owner'::app_role)) AND user_id IS DISTINCT FROM auth.uid())
WITH CHECK ((public.has_role(auth.uid(), 'admin'::app_role) OR public.has_role(auth.uid(), 'owner'::app_role)) AND user_id IS DISTINCT FROM auth.uid());