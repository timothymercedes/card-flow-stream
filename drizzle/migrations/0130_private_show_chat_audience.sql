DROP POLICY IF EXISTS "Chat reads follow the show audience" ON public.chat_messages;
CREATE POLICY "Chat reads follow the show audience" ON public.chat_messages
  AS RESTRICTIVE FOR SELECT TO anon, authenticated
  USING (public.security_review_stream_can_read(stream_id));

DROP POLICY IF EXISTS "Chat writes follow the show audience" ON public.chat_messages;
CREATE POLICY "Chat writes follow the show audience" ON public.chat_messages
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (public.security_review_stream_can_read(stream_id));

DROP POLICY IF EXISTS "Live reactions follow the show audience" ON public.message_reactions;
CREATE POLICY "Live reactions follow the show audience" ON public.message_reactions
  AS RESTRICTIVE FOR SELECT TO anon, authenticated
  USING (scope <> 'live' OR stream_id IS NULL OR public.security_review_stream_can_read(stream_id));

DROP POLICY IF EXISTS "Chat actions follow the show audience" ON public.stream_chat_actions;
CREATE POLICY "Chat actions follow the show audience" ON public.stream_chat_actions
  AS RESTRICTIVE FOR SELECT TO anon, authenticated
  USING (public.security_review_stream_can_read(stream_id));

DROP POLICY IF EXISTS "Live reactions are added inside the show audience" ON public.message_reactions;
CREATE POLICY "Live reactions are added inside the show audience" ON public.message_reactions
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (scope <> 'live' OR stream_id IS NULL OR public.security_review_stream_can_read(stream_id));