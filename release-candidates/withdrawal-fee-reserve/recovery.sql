-- Production switch-off. Keeps every record. Turns every switch off and closes the working steps; nothing is deleted.
update public.withdrawal_fee_settings set standard_fee_on = false, instant_available = false, instant_fee_on = false, updated_at = now();
revoke execute on function public.withdrawal_fee_attach(uuid, uuid, text, text, text, integer, integer, boolean) from service_role;
revoke execute on function public.owner_set_withdrawal_fee_settings(text, boolean, boolean, boolean, text, integer, text) from authenticated, service_role;
revoke execute on function public.owner_approve_withdrawal_fee_policy(text, text, text, timestamptz, text) from authenticated, service_role;
