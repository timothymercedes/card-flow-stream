-- CANDIDATE, NOT APPLIED. Needs owner approval. Isolated run: bash release-candidates/private-show-chat/run.sh
-- Found Dec 5 2026 with two test members and a private test show:
--   A. A signed-in member outside a private show's audience could read and post in its chat when they knew the show's id.
--   B. Signed-out visitors cannot read any live chat: the chat read rule calls can_see_mod_chat(), which visitors may not run,
--      so every visitor read ends in "permission denied" (also on public shows).
-- Part A makes chat, live reactions and chat actions follow the same audience rule the show row already uses
-- (security_review_stream_can_read: public shows for everyone not blocked, private shows for host + admitted co-hosts).
-- Part B is optional and separate: it only matters if visitors are meant to see chat on public shows.

-- ===== Part A: private show chat follows the show's audience =====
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

-- Added Dec 5 2026 (audit): an outsider could still add a reaction to a private show's comment by id.
DROP POLICY IF EXISTS "Live reactions are added inside the show audience" ON public.message_reactions;
CREATE POLICY "Live reactions are added inside the show audience" ON public.message_reactions
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (scope <> 'live' OR stream_id IS NULL OR public.security_review_stream_can_read(stream_id));

-- ===== Part B (optional, decide separately): let visitors read public chat on public shows =====
-- can_see_mod_chat() answers false for a visitor, so this exposes no moderator-only chat.
-- GRANT EXECUTE ON FUNCTION public.can_see_mod_chat(uuid) TO anon;
