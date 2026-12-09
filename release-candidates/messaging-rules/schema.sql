-- Messaging rules (owner directive Dec 9 2026, sections 7-9): three-minute edit and unsend limits for private
-- and group messages, Delete for me, and recorded delivery/read marks for group messages.
-- Changes four existing steps (time limit only), adds one table, one column and four functions.
-- Nothing is deleted; no existing message, history or evidence row is touched.

-- 1. Private messages: edit within 180 seconds of the original sent time (was 15 minutes).
CREATE OR REPLACE FUNCTION public.dm_edit(_id uuid, _content text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _uid uuid := auth.uid(); _m public.direct_messages%ROWTYPE;
BEGIN
  IF _uid IS NULL OR NOT public.security_actor_active() THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT * INTO _m FROM public.direct_messages WHERE id = _id FOR UPDATE;
  IF NOT FOUND OR _m.sender_id <> _uid THEN RAISE EXCEPTION 'Message not found'; END IF;
  IF _m.deleted_at IS NOT NULL THEN RAISE EXCEPTION 'This message was unsent'; END IF;
  IF _m.kind NOT IN ('text','emoji') THEN RAISE EXCEPTION 'Only text messages can be edited'; END IF;
  -- The limit runs from the original sent time on the server clock; an earlier edit never extends it.
  IF _m.created_at <= now() - interval '180 seconds' THEN RAISE EXCEPTION 'Messages can be edited for 3 minutes'; END IF;
  IF _content IS NULL OR length(btrim(_content)) = 0 OR length(_content) > 2000 THEN RAISE EXCEPTION 'Message must be 1..2000 chars'; END IF;
  IF public.comm_users_blocked(_m.sender_id, _m.recipient_id) THEN RAISE EXCEPTION 'You can''t message this person'; END IF;
  IF _content = _m.content THEN RETURN; END IF;
  INSERT INTO public.message_evidence (scope, message_id, event, actor_id, author_id, counterpart_id, prev_content, prev_attachment, message_created_at)
  VALUES ('dm', _m.id, 'edited', _uid, _m.sender_id, _m.recipient_id, _m.content, _m.attachment, _m.created_at);
  UPDATE public.direct_messages SET content = _content, edited_at = now(),
    safety_flag = CASE WHEN public.is_staff_member(_uid) THEN NULL ELSE public.comm_safety_flag(_content) END
   WHERE id = _id;
END $function$;

-- 2. Private messages: unsend for everyone within 180 seconds (had no limit).
CREATE OR REPLACE FUNCTION public.dm_unsend(_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _uid uuid := auth.uid(); _m public.direct_messages%ROWTYPE;
BEGIN
  IF _uid IS NULL OR NOT public.security_actor_active() THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT * INTO _m FROM public.direct_messages WHERE id = _id FOR UPDATE;
  IF NOT FOUND OR _m.sender_id <> _uid THEN RAISE EXCEPTION 'Message not found'; END IF;
  IF _m.deleted_at IS NOT NULL THEN RETURN; END IF;
  IF _m.created_at <= now() - interval '180 seconds' THEN RAISE EXCEPTION 'Messages can be unsent for 3 minutes'; END IF;
  INSERT INTO public.message_evidence (scope, message_id, event, actor_id, author_id, counterpart_id, prev_content, prev_attachment, message_created_at)
  VALUES ('dm', _m.id, 'unsent', _uid, _m.sender_id, _m.recipient_id, _m.content, _m.attachment, _m.created_at);
  -- The visible row keeps no content, so live updates never rebroadcast it.
  UPDATE public.direct_messages SET content = '', attachment = NULL, deleted_at = now(), safety_flag = NULL WHERE id = _id;
  DELETE FROM public.message_reactions WHERE scope = 'dm' AND message_id = _id;
END $function$;

-- 3. Group messages: edit within 180 seconds (was 15 minutes).
CREATE OR REPLACE FUNCTION public.edit_chat_group_message(_message_id uuid, _content text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _me uuid := public._chat_group_actor(); _msg public.chat_group_messages%ROWTYPE; _role text; _txt text := btrim(coalesce(_content, ''));
BEGIN
  SELECT * INTO _msg FROM public.chat_group_messages WHERE id = _message_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Message not found' USING ERRCODE = '42501'; END IF;
  _role := public._chat_group_role(_msg.group_id, _me);
  IF _msg.sender_id <> _me OR _msg.kind <> 'text' OR _msg.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'You can edit only your own text messages' USING ERRCODE = '42501';
  END IF;
  IF _msg.created_at <= now() - interval '180 seconds' THEN RETURN jsonb_build_object('ok', false, 'reason', 'too_late'); END IF;
  IF char_length(_txt) < 1 OR char_length(_txt) > 2000 THEN RAISE EXCEPTION 'A message has 1 to 2000 characters' USING ERRCODE = '22023'; END IF;
  IF _txt = _msg.content THEN RETURN jsonb_build_object('ok', true); END IF;
  INSERT INTO public.chat_group_message_history (message_id, group_id, event, actor_id, author_id, prev_content, prev_share)
  VALUES (_msg.id, _msg.group_id, 'edited', _me, _msg.sender_id, _msg.content, _msg.share);
  UPDATE public.chat_group_messages SET content = _txt, edited_at = now() WHERE id = _msg.id;
  RETURN jsonb_build_object('ok', true);
END $function$;

-- 4. Group messages: a member unsends their own message within 180 seconds. Owners and administrators may
--    still remove another member's message at any time (moderation), recorded as "removed".
CREATE OR REPLACE FUNCTION public.delete_chat_group_message(_message_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _me uuid := public._chat_group_actor(); _msg public.chat_group_messages%ROWTYPE; _role text; _event text;
BEGIN
  SELECT * INTO _msg FROM public.chat_group_messages WHERE id = _message_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Message not found' USING ERRCODE = '42501'; END IF;
  _role := public._chat_group_role(_msg.group_id, _me);
  IF _msg.kind = 'system' THEN RAISE EXCEPTION 'Group notices cannot be removed' USING ERRCODE = '42501'; END IF;
  IF _msg.deleted_at IS NOT NULL THEN RETURN jsonb_build_object('ok', true); END IF;
  IF _msg.sender_id = _me THEN
    IF _msg.created_at <= now() - interval '180 seconds' THEN RETURN jsonb_build_object('ok', false, 'reason', 'unsend_too_late'); END IF;
    _event := 'unsent';
  ELSIF _role IN ('owner', 'admin') THEN _event := 'removed';
  ELSE RAISE EXCEPTION 'You can remove only your own messages' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.chat_group_message_history (message_id, group_id, event, actor_id, author_id, prev_content, prev_share)
  VALUES (_msg.id, _msg.group_id, _event, _me, _msg.sender_id, _msg.content, _msg.share);
  UPDATE public.chat_group_messages SET content = '', share = NULL, mentions = '{}', deleted_at = now(), deleted_by = _me, pinned_at = NULL, pinned_by = NULL
   WHERE id = _msg.id;
  DELETE FROM public.chat_group_reactions WHERE message_id = _msg.id;
  RETURN jsonb_build_object('ok', true, 'event', _event);
END $function$;

-- 5. Delete for me: a member's own list of messages hidden from their own view. It never removes the message,
--    the other person's copy or any group member's copy.
CREATE OR REPLACE FUNCTION public.message_hide_allowed(_scope text, _message_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT CASE _scope
    WHEN 'dm' THEN EXISTS (SELECT 1 FROM public.direct_messages m WHERE m.id = _message_id AND auth.uid() IN (m.sender_id, m.recipient_id))
    WHEN 'group' THEN EXISTS (SELECT 1 FROM public.chat_group_messages g WHERE g.id = _message_id AND public.chat_group_my_status(g.group_id) = 'active')
    ELSE false END
$function$;
REVOKE ALL ON FUNCTION public.message_hide_allowed(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.message_hide_allowed(text, uuid) TO authenticated, service_role;

CREATE TABLE public.message_hidden_for_me (
  user_id uuid NOT NULL,
  scope text NOT NULL CHECK (scope IN ('dm', 'group')),
  message_id uuid NOT NULL,
  hidden_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, scope, message_id)
);
REVOKE ALL ON public.message_hidden_for_me FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.message_hidden_for_me TO authenticated;
GRANT ALL ON public.message_hidden_for_me TO service_role;
ALTER TABLE public.message_hidden_for_me ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read their own hidden-message list" ON public.message_hidden_for_me
  FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY "Members hide only messages they can read" ON public.message_hidden_for_me
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid() AND public.message_hide_allowed(scope, message_id));
CREATE POLICY "Members restore their own hidden messages" ON public.message_hidden_for_me
  FOR DELETE TO authenticated USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.message_hidden_limit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF (SELECT count(*) FROM public.message_hidden_for_me WHERE user_id = NEW.user_id) >= 5000 THEN
    RAISE EXCEPTION 'You have hidden the most messages allowed' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION public.message_hidden_limit() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_message_hidden_limit BEFORE INSERT ON public.message_hidden_for_me
  FOR EACH ROW EXECUTE FUNCTION public.message_hidden_limit();

-- 6. Group delivery and read marks, from recorded events only.
ALTER TABLE public.chat_group_members ADD COLUMN IF NOT EXISTS last_delivered_at timestamptz;

-- Called when a member's device loads their chats. Rows change only where a newer message is waiting, so a
-- second call changes nothing.
CREATE OR REPLACE FUNCTION public.mark_chat_groups_delivered()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _me uuid := auth.uid(); _n integer;
BEGIN
  IF _me IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  UPDATE public.chat_group_members m SET last_delivered_at = now()
   WHERE m.user_id = _me AND m.status = 'active'
     AND EXISTS (SELECT 1 FROM public.chat_group_messages y
                  WHERE y.group_id = m.group_id AND y.sender_id <> _me
                    AND y.created_at > coalesce(m.last_delivered_at, m.joined_at, m.created_at));
  GET DIAGNOSTICS _n = ROW_COUNT;
  RETURN _n;
END $function$;
REVOKE ALL ON FUNCTION public.mark_chat_groups_delivered() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_chat_groups_delivered() TO authenticated, service_role;

-- What a current member may know about the other members' delivery and reading. A read time is given only
-- when both the asker and that member share read receipts.
CREATE OR REPLACE FUNCTION public.chat_group_receipts(_group_id uuid)
 RETURNS TABLE(user_id uuid, delivered_at timestamptz, read_at timestamptz)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT m.user_id,
         CASE WHEN m.last_delivered_at IS NULL THEN m.last_read_at WHEN m.last_read_at IS NULL THEN m.last_delivered_at ELSE greatest(m.last_delivered_at, m.last_read_at) END,
         CASE WHEN public.comm_receipts_on(auth.uid()) AND public.comm_receipts_on(m.user_id) THEN m.last_read_at END
    FROM public.chat_group_members m
   WHERE m.group_id = _group_id AND m.status = 'active' AND m.user_id <> auth.uid()
     AND public.chat_group_my_status(_group_id) = 'active'
$function$;
REVOKE ALL ON FUNCTION public.chat_group_receipts(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_group_receipts(uuid) TO authenticated, service_role;

-- Members read membership rows without the private columns (each member's own mute, archive, delivery and
-- read times); those are answered only by the reviewed functions above and the member's own inbox.
REVOKE SELECT ON public.chat_group_members FROM authenticated;
GRANT SELECT (group_id, user_id, role, status, invited_by, joined_at, status_at, created_at) ON public.chat_group_members TO authenticated;
