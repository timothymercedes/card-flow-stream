-- Same access as before, written so each rule is checked once per query instead of once per row.
DROP POLICY "Staff read label reprint authorizations" ON public.order_label_reprints;
DROP POLICY "Sellers read their own label reprint authorizations" ON public.order_label_reprints;
CREATE POLICY "Staff and the order's seller read label reprint authorizations" ON public.order_label_reprints FOR SELECT TO authenticated
  USING (seller_id = (SELECT auth.uid())
      OR (SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role))
      OR (SELECT public.has_role((SELECT auth.uid()), 'owner'::public.app_role)));
DROP POLICY "Owner and admins read scheduled job runs" ON public.scheduled_job_runs;
CREATE POLICY "Owner and admins read scheduled job runs" ON public.scheduled_job_runs FOR SELECT TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'owner'::public.app_role)) OR (SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));