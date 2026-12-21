-- Production-safe switch-off: keeps every message and every recorded decision. New photos are no longer held
-- (the earlier behaviour); nothing is deleted and no permission is widened.
REVOKE EXECUTE ON FUNCTION public.review_live_chat_photo(uuid,boolean) FROM authenticated,service_role;
ALTER TABLE public.chat_messages DISABLE TRIGGER trg_chat_messages_zz_photo_review;
