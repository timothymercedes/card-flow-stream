-- REHEARSAL ONLY. Refuses to run once any member has hidden a message: use recovery.sql, which keeps every record.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.message_hidden_for_me) THEN RAISE EXCEPTION 'Hidden-message records exist: use recovery.sql, never this file'; END IF;
END $$;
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
  IF _m.created_at < now() - interval '15 minutes' THEN RAISE EXCEPTION 'Messages can be edited for 15 minutes'; END IF;
  IF _content IS NULL OR length(btrim(_content)) = 0 OR length(_content) > 2000 THEN RAISE EXCEPTION 'Message must be 1..2000 chars'; END IF;
  IF public.comm_users_blocked(_m.sender_id, _m.recipient_id) THEN RAISE EXCEPTION 'You can''t message this person'; END IF;
  IF _content = _m.content THEN RETURN; END IF;
  INSERT INTO public.message_evidence (scope, message_id, event, actor_id, author_id, counterpart_id, prev_content, prev_attachment, message_created_at)
  VALUES ('dm', _m.id, 'edited', _uid, _m.sender_id, _m.recipient_id, _m.content, _m.attachment, _m.created_at);
  UPDATE public.direct_messages SET content = _content, edited_at = now(),
    safety_flag = CASE WHEN public.is_staff_member(_uid) THEN NULL ELSE public.comm_safety_flag(_content) END
   WHERE id = _id;
END $function$;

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
  INSERT INTO public.message_evidence (scope, message_id, event, actor_id, author_id, counterpart_id, prev_content, prev_attachment, message_created_at)
  VALUES ('dm', _m.id, 'unsent', _uid, _m.sender_id, _m.recipient_id, _m.content, _m.attachment, _m.created_at);
  -- The visible row keeps no content, so live updates never rebroadcast it.
  UPDATE public.direct_messages SET content = '', attachment = NULL, deleted_at = now(), safety_flag = NULL WHERE id = _id;
  DELETE FROM public.message_reactions WHERE scope = 'dm' AND message_id = _id;
END $function$;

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
  IF _msg.created_at < now() - interval '15 minutes' THEN RETURN jsonb_build_object('ok', false, 'reason', 'too_late'); END IF;
  IF char_length(_txt) < 1 OR char_length(_txt) > 2000 THEN RAISE EXCEPTION 'A message has 1 to 2000 characters' USING ERRCODE = '22023'; END IF;
  IF _txt = _msg.content THEN RETURN jsonb_build_object('ok', true); END IF;
  INSERT INTO public.chat_group_message_history (message_id, group_id, event, actor_id, author_id, prev_content, prev_share)
  VALUES (_msg.id, _msg.group_id, 'edited', _me, _msg.sender_id, _msg.content, _msg.share);
  UPDATE public.chat_group_messages SET content = _txt, edited_at = now() WHERE id = _msg.id;
  RETURN jsonb_build_object('ok', true);
END $function$;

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
  IF _msg.sender_id = _me THEN _event := 'unsent';
  ELSIF _role IN ('owner', 'admin') THEN _event := 'removed';
  ELSE RAISE EXCEPTION 'You can remove only your own messages' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.chat_group_message_history (message_id, group_id, event, actor_id, author_id, prev_content, prev_share)
  VALUES (_msg.id, _msg.group_id, _event, _me, _msg.sender_id, _msg.content, _msg.share);
  UPDATE public.chat_group_messages SET content = '', share = NULL, mentions = '{}', deleted_at = now(), deleted_by = _me, pinned_at = NULL, pinned_by = NULL
   WHERE id = _msg.id;
  DELETE FROM public.chat_group_reactions WHERE message_id = _msg.id;
  RETURN jsonb_build_object('ok', true, 'event', _event);
END $function$;


DROP TABLE public.message_hidden_for_me;
DROP FUNCTION public.message_hidden_limit(), public.message_hide_allowed(text, uuid), public.mark_chat_groups_delivered(), public.chat_group_receipts(uuid);
REVOKE SELECT (group_id, user_id, role, status, invited_by, joined_at, status_at, created_at) ON public.chat_group_members FROM authenticated;
ALTER TABLE public.chat_group_members DROP COLUMN last_delivered_at;
GRANT SELECT ON public.chat_group_members TO authenticated;
