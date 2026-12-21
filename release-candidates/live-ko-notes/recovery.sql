-- Production-safe switch-off: keeps all requests, notes and history; never reopens bypasses.
REVOKE EXECUTE ON FUNCTION public.request_member_ko(uuid),public.answer_member_ko(uuid,boolean),public.post_live_chat_note(uuid,text,integer),public.clear_live_chat_note(uuid) FROM authenticated,service_role;
