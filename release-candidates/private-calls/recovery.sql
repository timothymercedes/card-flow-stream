-- Production switch-off: members can no longer start, answer or add people to private calls, so calling
-- stops at once. Every call record, preference, restriction, report and settings change is kept.
-- To switch calling back on, run the grants block at the end of schema.sql again.
REVOKE EXECUTE ON FUNCTION public.private_call_start(text, uuid, uuid) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.private_call_answer(uuid, boolean) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.private_call_invite(uuid, uuid) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.private_call_publish(uuid, text, text, text, boolean, boolean) FROM authenticated;
UPDATE public.private_call_settings SET calling_enabled = false, updated_at = now() WHERE id;
