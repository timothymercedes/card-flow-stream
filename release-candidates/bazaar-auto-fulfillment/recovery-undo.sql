-- Reverses recovery.sql: the Owner controls and the server steps work again. It switches nothing on by itself:
-- automatic buying stays off and paused, and every supplier stays off, until the Owner changes them.
GRANT EXECUTE ON FUNCTION public.owner_set_bazaar_fulfillment(boolean, integer, integer, integer, integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_set_bazaar_supplier_automation(uuid, boolean, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.bazaar_auto_claim(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.bazaar_auto_reserve_payment(uuid, integer, text) TO service_role;
DO $$ BEGIN IF to_regprocedure('public.owner_set_bazaar_fulfillment_limits(boolean, integer, integer, integer, integer, integer, integer, text)') IS NOT NULL THEN
  GRANT EXECUTE ON FUNCTION public.owner_set_bazaar_fulfillment_limits(boolean, integer, integer, integer, integer, integer, integer, text) TO authenticated; END IF; END $$;
