-- CANDIDATE, NOT APPLIED. Needs the owner's explicit approval (shared live database).
-- Step 1 of 2. Adds one function and changes nothing that exists, so the current site keeps working.
-- Safe to run twice. Undo with rollback.sql.
--
-- Who may read the name, street, city and postal code of an order:
--   the buyer of that order, always; the owner and administrators, always;
--   the seller only while the order was paid and is neither cancelled nor fully refunded.
-- Unknown payment states are closed to the seller.
CREATE OR REPLACE FUNCTION public.order_addresses(_order_ids uuid[])
RETURNS TABLE (order_id uuid, ship_name text, ship_address text, ship_city text, ship_zip text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  SELECT o.id, o.ship_name, o.ship_address, o.ship_city, o.ship_zip
  FROM public.orders o
  WHERE auth.uid() IS NOT NULL
    AND o.id = ANY (_order_ids[1:500])
    AND (
      o.buyer_id = auth.uid()
      OR public.has_role(auth.uid(), 'owner'::public.app_role)
      OR public.has_role(auth.uid(), 'admin'::public.app_role)
      OR (o.seller_id = auth.uid()
          AND coalesce(o.status, '') <> 'cancelled'
          AND o.payment_status IN ('paid', 'partial_refund', 'disputed', 'chargeback', 'chargeback_lost'))
    )
$fn$;
REVOKE ALL ON FUNCTION public.order_addresses(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.order_addresses(uuid[]) TO authenticated, service_role;
