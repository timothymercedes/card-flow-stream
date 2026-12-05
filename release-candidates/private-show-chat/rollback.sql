-- Restores the state before apply.sql (Part A). Part B, if it was run: REVOKE EXECUTE ON FUNCTION public.can_see_mod_chat(uuid) FROM anon;
DROP POLICY IF EXISTS "Chat reads follow the show audience" ON public.chat_messages;
DROP POLICY IF EXISTS "Chat writes follow the show audience" ON public.chat_messages;
DROP POLICY IF EXISTS "Live reactions follow the show audience" ON public.message_reactions;
DROP POLICY IF EXISTS "Chat actions follow the show audience" ON public.stream_chat_actions;
DROP POLICY IF EXISTS "Live reactions are added inside the show audience" ON public.message_reactions;
