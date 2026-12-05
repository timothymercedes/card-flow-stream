-- Restores the policy exactly as read from the live database on 2026-12-05.
CREATE POLICY "Trade participants update" ON public.trades
  FOR UPDATE TO authenticated
  USING ((auth.uid() = from_user) OR (auth.uid() = to_user));
