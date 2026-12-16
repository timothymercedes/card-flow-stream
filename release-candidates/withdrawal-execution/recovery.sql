-- Production switch-off. Keeps every record. New withdrawals can no longer be claimed for sending;
-- payouts already accepted by the provider can still be confirmed, failed or returned.
REVOKE EXECUTE ON FUNCTION public.withdrawal_begin(uuid, text, text, text, text, text, text) FROM service_role;
