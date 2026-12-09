-- Rehearsal only. Refuses to run once any group file message exists; use recovery.sql on the live site.
DO $d$ BEGIN
  IF EXISTS (SELECT 1 FROM public.chat_group_messages WHERE attachment IS NOT NULL OR kind IN ('attachment', 'voice')) THEN
    RAISE EXCEPTION 'Group file messages exist: use recovery.sql, which deletes nothing';
  END IF;
END $d$;
DROP FUNCTION public.send_chat_group_media(uuid, jsonb, uuid);
DROP INDEX public.chat_group_messages_attachment_path_key;
ALTER TABLE public.chat_group_messages DROP CONSTRAINT chat_group_messages_attachment_check;
ALTER TABLE public.chat_group_messages DROP CONSTRAINT chat_group_messages_kind_check;
ALTER TABLE public.chat_group_messages ADD CONSTRAINT chat_group_messages_kind_check CHECK (kind IN ('text', 'share', 'system'));
ALTER TABLE public.chat_group_messages DROP COLUMN attachment;
