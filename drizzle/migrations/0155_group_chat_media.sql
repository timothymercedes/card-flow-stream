-- Group chat photos, videos, PDF documents and voice messages. NOT applied to the shared database.
-- Adds one column and one new step; no existing step, rule or permission is replaced.
ALTER TABLE public.chat_group_messages ADD COLUMN attachment jsonb;
ALTER TABLE public.chat_group_messages DROP CONSTRAINT chat_group_messages_kind_check;
ALTER TABLE public.chat_group_messages ADD CONSTRAINT chat_group_messages_kind_check
  CHECK (kind IN ('text', 'share', 'system', 'attachment', 'voice'));
ALTER TABLE public.chat_group_messages ADD CONSTRAINT chat_group_messages_attachment_check
  CHECK ((kind IN ('attachment', 'voice')) = (attachment IS NOT NULL));
-- One stored file belongs to one message, so a retry cannot post it twice.
CREATE UNIQUE INDEX chat_group_messages_attachment_path_key ON public.chat_group_messages ((attachment ->> 'path')) WHERE attachment IS NOT NULL;

CREATE FUNCTION public.send_chat_group_media(_group_id uuid, _attachment jsonb, _reply_to_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE _me uuid := public._chat_group_actor(); _role text := public._chat_group_role(_group_id, _me);
  _path text; _mime text; _size numeric; _name text; _seconds numeric; _kind text; _label text; _max numeric; _uname text; _id uuid; _clean jsonb;
BEGIN
  IF _attachment IS NULL OR jsonb_typeof(_attachment) <> 'object' OR jsonb_typeof(_attachment -> 'size') IS DISTINCT FROM 'number' THEN
    RAISE EXCEPTION 'That file cannot be sent here' USING ERRCODE = '22023';
  END IF;
  _path := coalesce(_attachment ->> 'path', '');
  _mime := lower(btrim(split_part(coalesce(_attachment ->> 'mime', ''), ';', 1)));
  _size := (_attachment ->> 'size')::numeric;
  _name := nullif(left(btrim(coalesce(_attachment ->> 'name', '')), 120), '');
  -- Only a file the sender uploaded into their own private folder for this group.
  IF _path !~ ('^' || _me::text || '/groups/' || _group_id::text || '/[A-Za-z0-9]{8,64}\.[a-z0-9]{2,5}$') THEN
    RAISE EXCEPTION 'That file is not in your own folder' USING ERRCODE = '42501';
  END IF;
  IF _mime IN ('image/jpeg', 'image/png', 'image/webp', 'image/gif') THEN _kind := 'attachment'; _label := '📷 Photo'; _max := 10485760;
  ELSIF _mime IN ('video/mp4', 'video/quicktime', 'video/webm') THEN _kind := 'attachment'; _label := '🎬 Video'; _max := 52428800;
  ELSIF _mime = 'application/pdf' THEN _kind := 'attachment'; _label := '📄 Document'; _max := 10485760;
  ELSIF _mime IN ('audio/webm', 'audio/mp4', 'audio/mpeg', 'audio/ogg', 'audio/aac') THEN _kind := 'voice'; _label := '🎤 Voice message'; _max := 10485760;
  ELSE RAISE EXCEPTION 'Photos, videos, PDF documents and voice messages only' USING ERRCODE = '22023';
  END IF;
  IF _size < 1 OR _size > _max OR _size <> trunc(_size) THEN RAISE EXCEPTION 'That file is too large' USING ERRCODE = '22023'; END IF;
  IF _kind = 'voice' THEN
    IF jsonb_typeof(_attachment -> 'duration') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'A voice message lasts up to 2 minutes' USING ERRCODE = '22023'; END IF;
    _seconds := round((_attachment ->> 'duration')::numeric, 1);
    IF _seconds <= 0 OR _seconds > 120 THEN RAISE EXCEPTION 'A voice message lasts up to 2 minutes' USING ERRCODE = '22023'; END IF;
  END IF;
  IF (SELECT count(*) FROM public.chat_group_messages WHERE sender_id = _me AND kind <> 'system' AND created_at > now() - interval '30 seconds') >= 20
     OR (SELECT count(*) FROM public.chat_group_messages WHERE sender_id = _me AND kind IN ('attachment', 'voice') AND created_at > now() - interval '60 seconds') >= 10 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'slow_down');
  END IF;
  IF _reply_to_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.chat_group_messages WHERE id = _reply_to_id AND group_id = _group_id AND kind <> 'system') THEN
    RAISE EXCEPTION 'That message is not in this group' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'message-attachments' AND name = _path) THEN
    RAISE EXCEPTION 'Upload the file before sending it' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.chat_group_messages WHERE attachment ->> 'path' = _path) THEN
    RAISE EXCEPTION 'That file was already sent' USING ERRCODE = '22023';
  END IF;
  _clean := jsonb_strip_nulls(jsonb_build_object('path', _path, 'mime', _mime, 'size', _size, 'name', _name, 'duration', _seconds));
  SELECT username INTO _uname FROM public.profiles WHERE id = _me;
  INSERT INTO public.chat_group_messages (group_id, sender_id, sender_username, kind, content, attachment, reply_to_id, mentions)
  VALUES (_group_id, _me, coalesce(_uname, 'member'), _kind, _label, _clean, _reply_to_id, '{}')
  RETURNING id INTO _id;
  UPDATE public.chat_groups SET updated_at = now() WHERE id = _group_id;
  UPDATE public.chat_group_members SET last_read_at = now() WHERE group_id = _group_id AND user_id = _me;
  RETURN jsonb_build_object('ok', true, 'id', _id);
END $f$;
REVOKE ALL ON FUNCTION public.send_chat_group_media(uuid, jsonb, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.send_chat_group_media(uuid, jsonb, uuid) TO authenticated, service_role;
