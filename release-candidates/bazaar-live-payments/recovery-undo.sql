-- Reverses recovery.sql: the Owner control works again. It does not reopen payments by itself.
GRANT EXECUTE ON FUNCTION public.owner_set_bazaar_live_payments(boolean, text) TO authenticated;
