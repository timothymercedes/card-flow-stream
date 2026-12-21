-- Keep every show, message and notification. Disable only this new entry point.
REVOKE EXECUTE ON FUNCTION public.start_profile_ko(uuid,uuid[],text) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.ko_recipient_people(uuid[]) FROM authenticated;
