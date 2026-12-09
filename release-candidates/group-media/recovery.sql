-- Production-safe switch-off: members can no longer send group files; every message and file stays.
REVOKE EXECUTE ON FUNCTION public.send_chat_group_media(uuid, jsonb, uuid) FROM authenticated;
