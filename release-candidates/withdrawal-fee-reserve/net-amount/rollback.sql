-- Removes the two added functions; no record or existing step is touched.
drop function if exists public.withdrawal_apply_provider_state_net(uuid, text, text, integer, text, text, boolean, text, text);
drop function if exists public.withdrawal_send_amount(uuid);
