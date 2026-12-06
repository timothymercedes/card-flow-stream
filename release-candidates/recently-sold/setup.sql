-- Rehearsal-only. Mirrors the live row rules read (read-only) on Dec 6 2026 for the tables the projection reads,
-- so the checks can prove visitors still cannot read the underlying order tables directly.
ALTER TABLE public.bazaar_orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Buyer or admin reads bazaar orders" ON public.bazaar_orders FOR SELECT TO authenticated
  USING (buyer_id = auth.uid() OR public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner'));
ALTER TABLE public.disputes ENABLE ROW LEVEL SECURITY;
CREATE POLICY p_disputes_select ON public.disputes FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner') OR buyer_id = auth.uid() OR seller_id = auth.uid());
