-- Reverses recovery.sql: the Owner controls work again. It does not reopen payments or ID checks by itself.
GRANT EXECUTE ON FUNCTION public.owner_set_pickup_release(text, boolean, text) TO authenticated;
