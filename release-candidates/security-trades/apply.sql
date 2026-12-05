-- CANDIDATE, NOT APPLIED. Needs the owner's explicit approval (shared live database).
-- Removes a permission that is already switched off: the restrictive policy
-- "Workflow writes only UPDATE" (USING false) refuses every direct member update,
-- so "Trade participants update" grants nothing. All trade changes go through
-- postgres-owned SECURITY DEFINER functions (trade_action, trade_create,
-- trade_staff_action, record_trade_shipment_status, listing_close_followups) or the
-- service client, none of which use this policy. Removing it means the block no
-- longer depends on a second policy staying in place.
DROP POLICY IF EXISTS "Trade participants update" ON public.trades;
