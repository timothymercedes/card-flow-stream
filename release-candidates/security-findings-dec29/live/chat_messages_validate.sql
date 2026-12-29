CREATE OR REPLACE FUNCTION public.chat_messages_validate()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _is_staff boolean;
  _recent int;
  _profile_username text;
  _slow int;
  _parent public.chat_messages%ROWTYPE;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  _is_staff := public.is_stream_staff(NEW.stream_id, _uid)
            OR public.has_role(_uid,'admin') OR public.has_role(_uid,'owner') OR public.has_role(_uid,'moderator');

  IF NOT _is_staff THEN
    NEW.user_id := _uid;
    NEW.is_system := false;
    NEW.is_announcement := false;
    NEW.is_hype := false;
    -- Force username from caller's profile to prevent impersonation
    SELECT username INTO _profile_username FROM public.profiles WHERE id = _uid;
    IF _profile_username IS NULL THEN
      RAISE EXCEPTION 'Profile required to chat';
    END IF;
    NEW.username := _profile_username;
  ELSE
    IF NEW.user_id IS NOT NULL AND NEW.user_id <> _uid THEN
      RAISE EXCEPTION 'Cannot post as another user';
    END IF;
    -- For staff posting as themselves (non-system), enforce their own username
    IF NEW.user_id = _uid AND NOT NEW.is_system THEN
      SELECT username INTO _profile_username FROM public.profiles WHERE id = _uid;
      IF _profile_username IS NOT NULL THEN
        NEW.username := _profile_username;
      END IF;
    END IF;
  END IF;

  IF NEW.content IS NULL OR length(btrim(NEW.content)) = 0 OR length(NEW.content) > 500 THEN
    RAISE EXCEPTION 'Chat message must be 1..500 chars';
  END IF;

  SELECT count(*) INTO _recent FROM public.chat_messages
   WHERE user_id = _uid AND stream_id = NEW.stream_id AND created_at > now() - interval '1 minute';
  IF _recent >= 30 THEN
    RAISE EXCEPTION 'Slow down — chat rate limit reached';
  END IF;

  -- Fields only moderation actions may set.
  NEW.deleted_at := NULL; NEW.deleted_by := NULL; NEW.pinned_at := NULL; NEW.pinned_by := NULL; NEW.safety_flag := NULL;

  IF NOT _is_staff THEN
    -- Mute, timeout and ban are enforced here, not only on screen.
    IF public.comm_chat_restricted(NEW.stream_id, _uid) THEN
      RAISE EXCEPTION 'You can''t chat in this show right now';
    END IF;
    -- Slow mode (the automatic "joined" line does not count).
    IF NEW.content !~ '^👋 .* has joined the live$' THEN
      SELECT COALESCE(s.chat_slow_mode_sec, 0) INTO _slow FROM public.live_streams s WHERE s.id = NEW.stream_id;
      IF COALESCE(_slow, 0) > 0 AND EXISTS (SELECT 1 FROM public.chat_messages c
          WHERE c.stream_id = NEW.stream_id AND c.user_id = _uid AND c.content !~ '^👋 .* has joined the live$'
            AND c.created_at > now() - make_interval(secs => _slow)) THEN
        RAISE EXCEPTION 'Slow mode: wait a moment before chatting again';
      END IF;
    END IF;
    NEW.safety_flag := public.comm_safety_flag(NEW.content);
  END IF;

  -- Replies stay in the same show and cannot be used to reach someone who blocked you.
  IF NEW.reply_to_id IS NOT NULL THEN
    SELECT * INTO _parent FROM public.chat_messages c WHERE c.id = NEW.reply_to_id;
    IF NOT FOUND OR _parent.stream_id <> NEW.stream_id OR _parent.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'That comment is no longer available';
    END IF;
    IF _parent.user_id IS NOT NULL AND public.comm_users_blocked(_parent.user_id, _uid) THEN
      RAISE EXCEPTION 'You can''t reply to this person';
    END IF;
  END IF;

  -- Photos: only when the host allows them (staff always), and only from the sender's own folder.
  IF NEW.image_path IS NOT NULL THEN
    IF NEW.image_path !~ ('^live/' || NEW.stream_id::text || '/' || _uid::text || '/[A-Za-z0-9._-]{8,120}$') THEN
      RAISE EXCEPTION 'Photo must be in your own folder';
    END IF;
    IF NOT _is_staff AND NOT COALESCE((SELECT t.photos_enabled FROM public.stream_chat_settings t WHERE t.stream_id = NEW.stream_id), false) THEN
      RAISE EXCEPTION 'The host has not turned on photo sharing';
    END IF;
  END IF;

  RETURN NEW;
END; $function$;
