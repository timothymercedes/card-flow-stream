-- Recovery (keeps every record): stop using the gate and the correction without removing history.
REVOKE EXECUTE ON FUNCTION public.withdrawal_record_not_sent(uuid,uuid,text,jsonb) FROM service_role;
REVOKE EXECUTE ON FUNCTION public.seller_payout_controlled(uuid,text,interval) FROM service_role;
