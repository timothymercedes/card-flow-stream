-- Switch off new claims without deleting customer records. Old charge calls fail closed too.
revoke execute on function public.claim_live_win_payment_v2(uuid,uuid), public.claim_live_win_payment(uuid,uuid) from service_role;
