-- Restores exactly what was live on Dec 18 2026. Changes no rows.
BEGIN;
\i before.sql
DROP POLICY IF EXISTS "Buyers delete own unpaid orders" ON public.orders;
CREATE POLICY "Buyers delete own unpaid orders" ON public.orders
  FOR DELETE TO authenticated
  USING (auth.uid() = buyer_id AND payment_status = 'awaiting_payment');
COMMIT;
