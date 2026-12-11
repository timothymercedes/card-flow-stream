-- Reverses recovery.sql. Withdrawals stay off until the Owner switches them on again.
GRANT EXECUTE ON FUNCTION public.request_shipping_reserve_withdrawal(bigint, text, text), public.set_shipping_reserve_withdrawals(boolean) TO authenticated;
