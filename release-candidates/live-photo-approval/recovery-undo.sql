ALTER TABLE public.chat_messages ENABLE TRIGGER trg_chat_messages_zz_photo_review;
GRANT EXECUTE ON FUNCTION public.review_live_chat_photo(uuid,boolean) TO authenticated,service_role;
