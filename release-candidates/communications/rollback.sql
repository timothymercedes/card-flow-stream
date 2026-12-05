-- Rollback for the communications candidate. Restores the two validation functions exactly as before and removes the
-- new rules, functions and tables. New columns are left in place (unused and harmless); evidence rows are kept unless
-- the table drop below is run on purpose.
DROP TRIGGER IF EXISTS trg_direct_messages_guard_update ON public.direct_messages;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'Message attachments upload to own folder') THEN
    DROP POLICY "Message attachments upload to own folder" ON storage.objects;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'message_reactions') THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE public.message_reactions;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.direct_messages_validate() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  _uid uuid := auth.uid();
  _recent int;
  _cu text := current_user;
BEGIN
  -- Bypass for elevated server context (SECURITY DEFINER admin clients / cron).
  IF _cu IN ('postgres','supabase_admin','service_role','authenticator')
     AND current_setting('app.bypass_dm_check', true) = 'on' THEN
    RETURN NEW;
  END IF;

  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NEW.sender_id <> _uid THEN RAISE EXCEPTION 'Sender mismatch'; END IF;
  IF NEW.recipient_id = _uid THEN RAISE EXCEPTION 'Cannot message yourself'; END IF;
  IF NEW.content IS NULL OR length(btrim(NEW.content)) = 0 OR length(NEW.content) > 2000 THEN
    RAISE EXCEPTION 'Message must be 1..2000 chars';
  END IF;

  SELECT count(*) INTO _recent FROM public.direct_messages
    WHERE sender_id = _uid AND created_at > now() - interval '1 minute';
  IF _recent >= 60 THEN
    RAISE EXCEPTION 'Slow down — DM rate limit reached';
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.chat_messages_validate() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  _uid uuid := auth.uid();
  _is_staff boolean;
  _recent int;
  _profile_username text;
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

  RETURN NEW;
END; $function$;

DROP POLICY IF EXISTS "Reactions follow their message" ON public.message_reactions;
DROP POLICY IF EXISTS "Members react where they may post" ON public.message_reactions;
DROP POLICY IF EXISTS "Members remove own reactions" ON public.message_reactions;
DROP FUNCTION IF EXISTS public.dm_edit(uuid, text), public.dm_unsend(uuid), public.dm_mark_read(uuid), public.dm_mark_delivered(),
  public.touch_presence(), public.dm_presence(uuid[]), public.chat_remove_message(uuid, text), public.chat_pin_message(uuid, boolean),
  public.report_message(text, uuid, text, text), public.stream_moderation_log(uuid), public.purge_expired_message_evidence(),
  public.direct_messages_guard_update(), public.dm_receipts_pair(uuid, uuid), public.dm_is_participant(uuid),
  public.can_react_to_message(text, uuid, uuid), public.comm_users_blocked(uuid, uuid), public.comm_chat_restricted(uuid, uuid),
  public.comm_receipts_on(uuid), public.comm_safety_flag(text);

-- Data-bearing tables: run these four lines only if the stored settings, reactions and evidence should be discarded too.
-- DROP TABLE IF EXISTS public.message_reactions;
-- DROP TABLE IF EXISTS public.stream_chat_settings;
-- DROP TABLE IF EXISTS public.dm_conversation_settings, public.user_messaging_prefs;
-- DROP TABLE IF EXISTS public.message_evidence;  -- also needs: DROP FUNCTION public.message_evidence_guard() CASCADE;
