-- PullBid Live communications candidate: private messages, live chat, evidence, preferences.
-- Additive only (no drops, renames or type changes). Safe to run twice.
-- Needs the private storage bucket "message-attachments" created separately (storage tool).

-- ===== 1. New columns ==========================================================================
ALTER TABLE public.direct_messages
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'text',
  ADD COLUMN IF NOT EXISTS attachment jsonb,
  ADD COLUMN IF NOT EXISTS reply_to_id uuid,
  ADD COLUMN IF NOT EXISTS context_type text,
  ADD COLUMN IF NOT EXISTS context_id uuid,
  ADD COLUMN IF NOT EXISTS edited_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS delivered_at timestamptz,
  ADD COLUMN IF NOT EXISTS read_at timestamptz,
  ADD COLUMN IF NOT EXISTS safety_flag text;

ALTER TABLE public.chat_messages
  ADD COLUMN IF NOT EXISTS reply_to_id uuid,
  ADD COLUMN IF NOT EXISTS image_path text,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid,
  ADD COLUMN IF NOT EXISTS pinned_at timestamptz,
  ADD COLUMN IF NOT EXISTS pinned_by uuid,
  ADD COLUMN IF NOT EXISTS safety_flag text;

ALTER TABLE public.notification_preferences
  ADD COLUMN IF NOT EXISTS sms_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS sms_consent_at timestamptz,
  ADD COLUMN IF NOT EXISTS event_prefs jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS chat_messages_pinned_idx ON public.chat_messages (stream_id) WHERE pinned_at IS NOT NULL;

-- ===== 2. New tables ===========================================================================
CREATE TABLE IF NOT EXISTS public.user_messaging_prefs (
  user_id uuid PRIMARY KEY,
  read_receipts boolean NOT NULL DEFAULT true,
  show_presence boolean NOT NULL DEFAULT true,
  last_active_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.user_messaging_prefs TO authenticated;
GRANT ALL ON public.user_messaging_prefs TO service_role;
ALTER TABLE public.user_messaging_prefs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Members manage own messaging privacy" ON public.user_messaging_prefs;
CREATE POLICY "Members manage own messaging privacy" ON public.user_messaging_prefs
  FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE TABLE IF NOT EXISTS public.dm_conversation_settings (
  user_id uuid NOT NULL,
  other_id uuid NOT NULL,
  muted boolean NOT NULL DEFAULT false,
  theme text,
  last_read_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, other_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.dm_conversation_settings TO authenticated;
GRANT ALL ON public.dm_conversation_settings TO service_role;
ALTER TABLE public.dm_conversation_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Members manage own conversation settings" ON public.dm_conversation_settings;
CREATE POLICY "Members manage own conversation settings" ON public.dm_conversation_settings
  FOR ALL TO authenticated USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid() AND (theme IS NULL OR char_length(theme) <= 32));

CREATE TABLE IF NOT EXISTS public.message_reactions (
  scope text NOT NULL CHECK (scope IN ('dm','live')),
  message_id uuid NOT NULL,
  user_id uuid NOT NULL,
  emoji text NOT NULL CHECK (char_length(emoji) BETWEEN 1 AND 16),
  stream_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (scope, message_id, user_id, emoji)
);
CREATE INDEX IF NOT EXISTS message_reactions_stream_idx ON public.message_reactions (stream_id) WHERE stream_id IS NOT NULL;
GRANT SELECT ON public.message_reactions TO anon;
GRANT SELECT, INSERT, DELETE ON public.message_reactions TO authenticated;
GRANT ALL ON public.message_reactions TO service_role;
ALTER TABLE public.message_reactions ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.stream_chat_settings (
  stream_id uuid PRIMARY KEY,
  photos_enabled boolean NOT NULL DEFAULT false,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.stream_chat_settings TO anon;
GRANT SELECT, INSERT, UPDATE ON public.stream_chat_settings TO authenticated;
GRANT ALL ON public.stream_chat_settings TO service_role;
ALTER TABLE public.stream_chat_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Viewers of a show read its chat settings" ON public.stream_chat_settings;
CREATE POLICY "Viewers of a show read its chat settings" ON public.stream_chat_settings
  FOR SELECT TO anon, authenticated
  USING (EXISTS (SELECT 1 FROM public.live_streams s WHERE s.id = stream_chat_settings.stream_id));
DROP POLICY IF EXISTS "Host sets chat settings" ON public.stream_chat_settings;
CREATE POLICY "Host sets chat settings" ON public.stream_chat_settings
  FOR INSERT TO authenticated
  WITH CHECK (updated_by = auth.uid() AND EXISTS (SELECT 1 FROM public.live_streams s WHERE s.id = stream_chat_settings.stream_id AND s.seller_id = auth.uid()));
DROP POLICY IF EXISTS "Host updates chat settings" ON public.stream_chat_settings;
CREATE POLICY "Host updates chat settings" ON public.stream_chat_settings
  FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.live_streams s WHERE s.id = stream_chat_settings.stream_id AND s.seller_id = auth.uid()))
  WITH CHECK (updated_by = auth.uid() AND EXISTS (SELECT 1 FROM public.live_streams s WHERE s.id = stream_chat_settings.stream_id AND s.seller_id = auth.uid()));

-- Evidence: originals, every revision, unsend/removal, pins and reports. Service-only; no member or staff browser access.
CREATE TABLE IF NOT EXISTS public.message_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope text NOT NULL CHECK (scope IN ('dm','live')),
  message_id uuid NOT NULL,
  event text NOT NULL CHECK (event IN ('edited','unsent','removed','reported','pinned','unpinned')),
  actor_id uuid,
  author_id uuid,
  counterpart_id uuid,
  stream_id uuid,
  prev_content text,
  prev_attachment jsonb,
  reason text,
  report_id uuid,
  message_created_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  retain_until timestamptz NOT NULL DEFAULT (now() + interval '24 months'),
  legal_hold boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS message_evidence_message_idx ON public.message_evidence (message_id);
CREATE INDEX IF NOT EXISTS message_evidence_author_idx ON public.message_evidence (author_id, created_at DESC);
CREATE INDEX IF NOT EXISTS message_evidence_stream_idx ON public.message_evidence (stream_id, created_at DESC) WHERE stream_id IS NOT NULL;
REVOKE ALL ON public.message_evidence FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.message_evidence TO service_role;
ALTER TABLE public.message_evidence ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.message_evidence_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (to_jsonb(NEW) - 'retain_until' - 'legal_hold') IS DISTINCT FROM (to_jsonb(OLD) - 'retain_until' - 'legal_hold') THEN
      RAISE EXCEPTION 'Message evidence cannot be changed';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF OLD.legal_hold OR OLD.retain_until > now() THEN
      RAISE EXCEPTION 'Message evidence is still inside its retention period';
    END IF;
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Message evidence cannot be truncated';
END $$;
DROP TRIGGER IF EXISTS trg_message_evidence_guard ON public.message_evidence;
CREATE TRIGGER trg_message_evidence_guard BEFORE UPDATE OR DELETE ON public.message_evidence
  FOR EACH ROW EXECUTE FUNCTION public.message_evidence_guard();
DROP TRIGGER IF EXISTS trg_message_evidence_no_truncate ON public.message_evidence;
CREATE TRIGGER trg_message_evidence_no_truncate BEFORE TRUNCATE ON public.message_evidence
  FOR EACH STATEMENT EXECUTE FUNCTION public.message_evidence_guard();

-- ===== 3. Internal helpers (not callable by members) ===========================================
CREATE OR REPLACE FUNCTION public.comm_users_blocked(_a uuid, _b uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_blocks b
    WHERE (b.blocker_id = _a AND b.blocked_id = _b) OR (b.blocker_id = _b AND b.blocked_id = _a));
$$;

CREATE OR REPLACE FUNCTION public.comm_chat_restricted(_stream uuid, _user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT COALESCE((
    SELECT a.action IN ('mute','ban') OR (a.action = 'timeout' AND a.expires_at IS NOT NULL AND a.expires_at > now())
    FROM public.stream_chat_actions a
    WHERE a.stream_id = _stream AND a.target_user_id = _user
    ORDER BY a.created_at DESC LIMIT 1), false);
$$;

CREATE OR REPLACE FUNCTION public.comm_receipts_on(_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT COALESCE((SELECT p.read_receipts FROM public.user_messaging_prefs p WHERE p.user_id = _user), true);
$$;

-- Link and off-platform payment detection. Links to pullbidlive.com are not flagged.
CREATE OR REPLACE FUNCTION public.comm_safety_flag(_content text) RETURNS text
LANGUAGE plpgsql IMMUTABLE SET search_path TO 'public' AS $$
DECLARE _c text := lower(regexp_replace(COALESCE(_content, ''), '(https?://)?(www\.)?pullbidlive\.com[^\s]*', ' ', 'gi'));
BEGIN
  IF _c ~ '(zelle|venmo|cash\s?app|paypal|whats\s?app|telegram|gift\s?card|wire transfer|western union|bitcoin|crypto wallet|friends (and|&) family)' THEN
    RETURN 'off_platform';
  END IF;
  IF _c ~ '(https?://|www\.)[^\s]+' OR _c ~ '\m[a-z0-9-]{2,}\.(com|net|org|io|co|xyz|ru|cn|top|link|info|biz|app|me|ly|shop|store|live)(/[^\s]*)?(\s|$)' THEN
    RETURN 'link';
  END IF;
  RETURN NULL;
END $$;

REVOKE ALL ON FUNCTION public.comm_users_blocked(uuid, uuid), public.comm_chat_restricted(uuid, uuid),
  public.comm_receipts_on(uuid), public.comm_safety_flag(text), public.message_evidence_guard() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.comm_users_blocked(uuid, uuid), public.comm_chat_restricted(uuid, uuid),
  public.comm_receipts_on(uuid), public.comm_safety_flag(text) TO service_role;

-- ===== 4. Private messages: send rules ========================================================
CREATE OR REPLACE FUNCTION public.direct_messages_validate() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  _uid uuid := auth.uid();
  _recent int;
  _cu text := current_user;
  _req public.message_requests%ROWTYPE;
  _staff boolean;
  _has_order boolean;
  _new_account boolean;
  _name text;
  _mime text; _size bigint; _path text; _dur numeric;
BEGIN
  -- Bypass for elevated server context (SECURITY DEFINER admin clients / cron). Unchanged.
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

  -- Fields only the server may set.
  NEW.read := false; NEW.read_at := NULL; NEW.delivered_at := NULL;
  NEW.edited_at := NULL; NEW.deleted_at := NULL;
  SELECT username INTO _name FROM public.profiles WHERE id = _uid;
  IF _name IS NOT NULL THEN NEW.sender_username := _name; END IF;

  -- Blocks apply to every kind of message, reply and attachment.
  IF public.comm_users_blocked(_uid, NEW.recipient_id) THEN
    RAISE EXCEPTION 'You can''t message this person';
  END IF;

  _staff := public.is_staff_member(_uid);
  _has_order := EXISTS (SELECT 1 FROM public.orders o
    WHERE (o.buyer_id = _uid AND o.seller_id = NEW.recipient_id) OR (o.seller_id = _uid AND o.buyer_id = NEW.recipient_id));

  -- Message requests: accepted either way, or the sender's own pending request (first messages are the request).
  IF NOT _staff AND NOT _has_order THEN
    SELECT * INTO _req FROM public.message_requests r
     WHERE (r.sender_id = _uid AND r.recipient_id = NEW.recipient_id) OR (r.sender_id = NEW.recipient_id AND r.recipient_id = _uid)
     ORDER BY (r.status = 'accepted') DESC, r.created_at DESC LIMIT 1;
    IF NOT FOUND THEN
      INSERT INTO public.message_requests (sender_id, sender_username, recipient_id)
      VALUES (_uid, COALESCE(_name, 'user'), NEW.recipient_id);
    ELSIF _req.status = 'accepted' THEN
      NULL;
    ELSIF _req.status = 'pending' AND _req.sender_id = _uid THEN
      SELECT count(*) INTO _recent FROM public.direct_messages
       WHERE sender_id = _uid AND recipient_id = NEW.recipient_id AND created_at >= _req.created_at;
      IF _recent >= 5 THEN RAISE EXCEPTION 'Wait for them to accept your message request'; END IF;
    ELSIF _req.status = 'pending' THEN
      RAISE EXCEPTION 'Accept their message request first';
    ELSE
      RAISE EXCEPTION 'This person is not accepting messages from you';
    END IF;
  END IF;

  -- Kind and attachment.
  IF NEW.kind NOT IN ('text','emoji','attachment','voice') THEN RAISE EXCEPTION 'Unknown message kind'; END IF;
  IF NEW.kind IN ('attachment','voice') THEN
    IF NEW.attachment IS NULL OR jsonb_typeof(NEW.attachment) <> 'object' THEN RAISE EXCEPTION 'Attachment details missing'; END IF;
    _path := NEW.attachment->>'path'; _mime := lower(COALESCE(NEW.attachment->>'mime', ''));
    _size := COALESCE((NEW.attachment->>'size')::bigint, 0); _dur := COALESCE((NEW.attachment->>'duration')::numeric, 0);
    IF _path IS NULL OR _path !~ ('^' || _uid::text || '/[A-Za-z0-9._-]{8,120}$') THEN RAISE EXCEPTION 'Attachment must be in your own folder'; END IF;
    IF length(COALESCE(NEW.attachment->>'name', '')) > 200 THEN RAISE EXCEPTION 'Attachment name too long'; END IF;
    IF NEW.kind = 'voice' THEN
      IF _mime NOT IN ('audio/webm','audio/mp4','audio/mpeg','audio/ogg','audio/aac') THEN RAISE EXCEPTION 'Unsupported voice format'; END IF;
      IF _size <= 0 OR _size > 10485760 OR _dur <= 0 OR _dur > 125 THEN RAISE EXCEPTION 'Voice messages can be up to 2 minutes'; END IF;
    ELSIF _mime IN ('image/jpeg','image/png','image/webp','image/gif','application/pdf') THEN
      IF _size <= 0 OR _size > 10485760 THEN RAISE EXCEPTION 'Photos and documents can be up to 10 MB'; END IF;
    ELSIF _mime IN ('video/mp4','video/quicktime','video/webm') THEN
      IF _size <= 0 OR _size > 52428800 THEN RAISE EXCEPTION 'Videos can be up to 50 MB'; END IF;
    ELSE
      RAISE EXCEPTION 'This file type is not allowed';
    END IF;
  ELSE
    NEW.attachment := NULL;
  END IF;

  -- Replies stay inside the same conversation.
  IF NEW.reply_to_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.direct_messages m
      WHERE m.id = NEW.reply_to_id AND ((m.sender_id = _uid AND m.recipient_id = NEW.recipient_id) OR (m.sender_id = NEW.recipient_id AND m.recipient_id = _uid))) THEN
    RAISE EXCEPTION 'Reply target is not in this conversation';
  END IF;

  -- Transaction context must involve both people.
  IF NEW.context_type IS NULL THEN
    NEW.context_id := NULL;
  ELSIF NEW.context_id IS NULL THEN
    RAISE EXCEPTION 'Context reference missing';
  ELSIF NEW.context_type = 'order' THEN
    IF NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.id = NEW.context_id
        AND ((o.buyer_id = _uid AND o.seller_id = NEW.recipient_id) OR (o.seller_id = _uid AND o.buyer_id = NEW.recipient_id))) THEN
      RAISE EXCEPTION 'That order is not between you two';
    END IF;
  ELSIF NEW.context_type = 'listing' THEN
    IF NOT EXISTS (SELECT 1 FROM public.listings l WHERE l.id = NEW.context_id AND l.seller_id IN (_uid, NEW.recipient_id)) THEN
      RAISE EXCEPTION 'That listing does not belong to either of you';
    END IF;
  ELSIF NEW.context_type = 'offer' THEN
    IF NOT EXISTS (SELECT 1 FROM public.offers f WHERE f.id = NEW.context_id
        AND ((f.buyer_id = _uid AND f.seller_id = NEW.recipient_id) OR (f.seller_id = _uid AND f.buyer_id = NEW.recipient_id))) THEN
      RAISE EXCEPTION 'That offer is not between you two';
    END IF;
  ELSIF NEW.context_type = 'auction' THEN
    IF NOT EXISTS (SELECT 1 FROM public.live_streams s WHERE s.id = NEW.context_id AND s.seller_id IN (_uid, NEW.recipient_id)) THEN
      RAISE EXCEPTION 'That show does not belong to either of you';
    END IF;
  ELSE
    RAISE EXCEPTION 'Unknown context type';
  END IF;

  -- Rate limits and spam.
  SELECT count(*) INTO _recent FROM public.direct_messages
    WHERE sender_id = _uid AND created_at > now() - interval '1 minute';
  IF _recent >= 60 THEN RAISE EXCEPTION 'Slow down — DM rate limit reached'; END IF;

  IF NOT _staff THEN
    _new_account := COALESCE((SELECT p.created_at > now() - interval '24 hours' FROM public.profiles p WHERE p.id = _uid), true);
    IF _new_account THEN
      SELECT count(*) INTO _recent FROM public.direct_messages WHERE sender_id = _uid AND created_at > now() - interval '1 hour';
      IF _recent >= 20 THEN RAISE EXCEPTION 'New accounts can send 20 messages an hour'; END IF;
    END IF;
    SELECT count(DISTINCT recipient_id) INTO _recent FROM public.direct_messages
      WHERE sender_id = _uid AND content = NEW.content AND recipient_id <> NEW.recipient_id
        AND created_at > now() - interval '10 minutes' AND length(NEW.content) >= 12;
    IF _recent >= 3 THEN RAISE EXCEPTION 'This looks like spam. Please don''t send the same message to many people'; END IF;
    NEW.safety_flag := public.comm_safety_flag(NEW.content);
    IF NEW.safety_flag = 'link' AND _new_account THEN NEW.safety_flag := 'new_account_link'; END IF;
  ELSE
    NEW.safety_flag := NULL;
  END IF;

  RETURN NEW;
END;
$function$;

-- Members may only flip "read" directly; edits, unsend and receipts go through the functions below.
CREATE OR REPLACE FUNCTION public.dm_receipts_pair(_a uuid, _b uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT auth.uid() IN (_a, _b) AND public.comm_receipts_on(_a) AND public.comm_receipts_on(_b);
$$;
REVOKE ALL ON FUNCTION public.dm_receipts_pair(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dm_receipts_pair(uuid, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.direct_messages_guard_update() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  -- Only direct member writes are restricted; fixed SECURITY DEFINER functions and the service run as other roles.
  IF current_user NOT IN ('anon', 'authenticated') THEN RETURN NEW; END IF;
  IF (to_jsonb(NEW) - 'read' - 'read_at') IS DISTINCT FROM (to_jsonb(OLD) - 'read' - 'read_at') THEN
    RAISE EXCEPTION 'Messages can only be changed with the edit or unsend actions';
  END IF;
  IF NEW.read IS TRUE AND OLD.read IS NOT TRUE AND public.dm_receipts_pair(OLD.sender_id, OLD.recipient_id) THEN
    NEW.read_at := COALESCE(OLD.read_at, now());
  ELSE
    NEW.read := OLD.read; NEW.read_at := OLD.read_at;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_direct_messages_guard_update ON public.direct_messages;
CREATE TRIGGER trg_direct_messages_guard_update BEFORE UPDATE ON public.direct_messages
  FOR EACH ROW EXECUTE FUNCTION public.direct_messages_guard_update();

CREATE OR REPLACE FUNCTION public.dm_edit(_id uuid, _content text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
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
END $$;

CREATE OR REPLACE FUNCTION public.dm_unsend(_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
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
END $$;

CREATE OR REPLACE FUNCTION public.dm_mark_read(_other uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _uid uuid := auth.uid();
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  INSERT INTO public.dm_conversation_settings (user_id, other_id, last_read_at) VALUES (_uid, _other, now())
  ON CONFLICT (user_id, other_id) DO UPDATE SET last_read_at = now(), updated_at = now();
  UPDATE public.direct_messages SET delivered_at = now()
   WHERE recipient_id = _uid AND sender_id = _other AND delivered_at IS NULL;
  -- The sender only learns a message was read when both people keep read receipts on.
  IF public.comm_receipts_on(_uid) AND public.comm_receipts_on(_other) THEN
    UPDATE public.direct_messages SET read = true, read_at = now()
     WHERE recipient_id = _uid AND sender_id = _other AND read IS NOT TRUE;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.dm_mark_delivered() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _uid uuid := auth.uid(); _n integer;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  UPDATE public.direct_messages SET delivered_at = now()
   WHERE recipient_id = _uid AND delivered_at IS NULL AND created_at > now() - interval '30 days';
  GET DIAGNOSTICS _n = ROW_COUNT;
  RETURN _n;
END $$;

-- ===== 5. Presence =============================================================================
CREATE OR REPLACE FUNCTION public.touch_presence() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _uid uuid := auth.uid();
BEGIN
  IF _uid IS NULL THEN RETURN; END IF;
  INSERT INTO public.user_messaging_prefs (user_id, last_active_at) VALUES (_uid, now())
  ON CONFLICT (user_id) DO UPDATE SET last_active_at = now()
   WHERE public.user_messaging_prefs.last_active_at IS NULL OR public.user_messaging_prefs.last_active_at < now() - interval '45 seconds';
END $$;

-- Presence is shown only to people you already talk to, never to blocked users, and only when you allow it.
CREATE OR REPLACE FUNCTION public.dm_presence(_ids uuid[]) RETURNS TABLE (user_id uuid, online boolean, last_active_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT p.user_id, p.last_active_at > now() - interval '5 minutes', p.last_active_at
  FROM public.user_messaging_prefs p
  WHERE auth.uid() IS NOT NULL
    AND p.user_id = ANY (_ids[1:100]) AND p.show_presence AND p.last_active_at IS NOT NULL
    AND COALESCE((SELECT me.show_presence FROM public.user_messaging_prefs me WHERE me.user_id = auth.uid()), true)
    AND NOT public.comm_users_blocked(p.user_id, auth.uid())
    AND EXISTS (SELECT 1 FROM public.message_requests r WHERE r.status = 'accepted'
      AND ((r.sender_id = auth.uid() AND r.recipient_id = p.user_id) OR (r.sender_id = p.user_id AND r.recipient_id = auth.uid())));
$$;

-- ===== 6. Reactions ============================================================================
CREATE OR REPLACE FUNCTION public.dm_is_participant(_message uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.direct_messages m WHERE m.id = _message AND auth.uid() IN (m.sender_id, m.recipient_id));
$$;

CREATE OR REPLACE FUNCTION public.can_react_to_message(_scope text, _message uuid, _stream uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _uid uuid := auth.uid();
BEGIN
  IF _uid IS NULL OR NOT public.security_actor_active() THEN RETURN false; END IF;
  IF (SELECT count(*) FROM public.message_reactions r WHERE r.user_id = _uid AND r.created_at > now() - interval '1 minute') >= 60 THEN RETURN false; END IF;
  IF _scope = 'dm' THEN
    RETURN _stream IS NULL AND EXISTS (SELECT 1 FROM public.direct_messages m WHERE m.id = _message AND m.deleted_at IS NULL
      AND _uid IN (m.sender_id, m.recipient_id) AND NOT public.comm_users_blocked(m.sender_id, m.recipient_id));
  END IF;
  RETURN EXISTS (SELECT 1 FROM public.chat_messages c WHERE c.id = _message AND c.stream_id = _stream AND c.deleted_at IS NULL
    AND c.audience = 'public' AND NOT public.comm_chat_restricted(c.stream_id, _uid)
    AND (c.user_id IS NULL OR NOT public.comm_users_blocked(c.user_id, _uid)));
END $$;

REVOKE ALL ON FUNCTION public.dm_is_participant(uuid), public.can_react_to_message(text, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.dm_is_participant(uuid) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_react_to_message(text, uuid, uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS "Reactions follow their message" ON public.message_reactions;
CREATE POLICY "Reactions follow their message" ON public.message_reactions
  FOR SELECT TO anon, authenticated USING (scope = 'live' OR public.dm_is_participant(message_id));
DROP POLICY IF EXISTS "Members react where they may post" ON public.message_reactions;
CREATE POLICY "Members react where they may post" ON public.message_reactions
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid() AND public.can_react_to_message(scope, message_id, stream_id));
DROP POLICY IF EXISTS "Members remove own reactions" ON public.message_reactions;
CREATE POLICY "Members remove own reactions" ON public.message_reactions
  FOR DELETE TO authenticated USING (user_id = auth.uid());

-- ===== 7. Live chat: server-side enforcement ===================================================
CREATE OR REPLACE FUNCTION public.chat_messages_validate() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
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

CREATE OR REPLACE FUNCTION public.chat_remove_message(_id uuid, _reason text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _uid uuid := auth.uid(); _m public.chat_messages%ROWTYPE; _staff boolean;
BEGIN
  IF _uid IS NULL OR NOT public.security_actor_active() THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT * INTO _m FROM public.chat_messages WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Comment not found'; END IF;
  _staff := public.is_stream_staff(_m.stream_id, _uid) OR public.is_staff_member(_uid);
  IF NOT _staff AND _m.user_id IS DISTINCT FROM _uid THEN RAISE EXCEPTION 'Only the host, moderators or the author can remove a comment'; END IF;
  IF _m.deleted_at IS NOT NULL THEN RETURN; END IF;
  INSERT INTO public.message_evidence (scope, message_id, event, actor_id, author_id, stream_id, prev_content, prev_attachment, reason, message_created_at)
  VALUES ('live', _m.id, CASE WHEN _m.user_id = _uid THEN 'unsent' ELSE 'removed' END, _uid, _m.user_id, _m.stream_id, _m.content,
          CASE WHEN _m.image_path IS NULL THEN NULL ELSE jsonb_build_object('path', _m.image_path) END, left(_reason, 500), _m.created_at);
  UPDATE public.chat_messages SET content = '[removed]', image_path = NULL, deleted_at = now(), deleted_by = _uid,
    pinned_at = NULL, pinned_by = NULL, safety_flag = NULL WHERE id = _id;
  DELETE FROM public.message_reactions WHERE scope = 'live' AND message_id = _id;
END $$;

CREATE OR REPLACE FUNCTION public.chat_pin_message(_id uuid, _pin boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _uid uuid := auth.uid(); _m public.chat_messages%ROWTYPE;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT * INTO _m FROM public.chat_messages WHERE id = _id FOR UPDATE;
  IF NOT FOUND OR _m.deleted_at IS NOT NULL THEN RAISE EXCEPTION 'Comment not found'; END IF;
  IF NOT public.is_stream_staff(_m.stream_id, _uid) THEN RAISE EXCEPTION 'Only the host or moderators can pin comments'; END IF;
  IF _m.audience <> 'public' THEN RAISE EXCEPTION 'Only public comments can be pinned'; END IF;
  IF _pin THEN
    UPDATE public.chat_messages SET pinned_at = NULL, pinned_by = NULL WHERE stream_id = _m.stream_id AND pinned_at IS NOT NULL AND id <> _id;
    UPDATE public.chat_messages SET pinned_at = now(), pinned_by = _uid WHERE id = _id;
  ELSE
    UPDATE public.chat_messages SET pinned_at = NULL, pinned_by = NULL WHERE id = _id;
  END IF;
  INSERT INTO public.message_evidence (scope, message_id, event, actor_id, author_id, stream_id, message_created_at)
  VALUES ('live', _m.id, CASE WHEN _pin THEN 'pinned' ELSE 'unpinned' END, _uid, _m.user_id, _m.stream_id, _m.created_at);
END $$;

-- ===== 8. Reports and moderation log ===========================================================
-- One call files the report and keeps a copy of the reported message, so a later unsend cannot erase it.
CREATE OR REPLACE FUNCTION public.report_message(_scope text, _message uuid, _category text, _reason text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _uid uuid := auth.uid(); _name text; _rid uuid; _d public.direct_messages%ROWTYPE; _c public.chat_messages%ROWTYPE;
BEGIN
  IF _uid IS NULL OR NOT public.security_actor_active() THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF length(btrim(COALESCE(_reason, ''))) < 10 THEN RAISE EXCEPTION 'Please describe the issue in at least 10 characters'; END IF;
  IF (SELECT count(*) FROM public.user_reports r WHERE r.reporter_id = _uid AND r.created_at > now() - interval '1 hour') >= 20 THEN
    RAISE EXCEPTION 'Report limit reached. Please try again later';
  END IF;
  SELECT username INTO _name FROM public.profiles WHERE id = _uid;
  IF _scope = 'dm' THEN
    SELECT * INTO _d FROM public.direct_messages WHERE id = _message;
    IF NOT FOUND OR _uid NOT IN (_d.sender_id, _d.recipient_id) OR _d.sender_id = _uid THEN RAISE EXCEPTION 'Message not found'; END IF;
    INSERT INTO public.user_reports (reporter_id, reporter_username, target_type, target_id, target_label, category, reason)
    VALUES (_uid, COALESCE(_name, 'user'), 'message', _d.id, left('@' || COALESCE(_d.sender_username, 'user') || ' (private message)', 200), left(_category, 60), left(btrim(_reason), 1000))
    RETURNING id INTO _rid;
    INSERT INTO public.message_evidence (scope, message_id, event, actor_id, author_id, counterpart_id, prev_content, prev_attachment, reason, report_id, message_created_at)
    VALUES ('dm', _d.id, 'reported', _uid, _d.sender_id, _d.recipient_id, _d.content, _d.attachment, left(_category, 60), _rid, _d.created_at);
  ELSIF _scope = 'live' THEN
    SELECT * INTO _c FROM public.chat_messages WHERE id = _message;
    IF NOT FOUND OR (_c.audience <> 'public' AND NOT public.can_see_mod_chat(_c.stream_id)) OR _c.user_id = _uid THEN RAISE EXCEPTION 'Comment not found'; END IF;
    INSERT INTO public.user_reports (reporter_id, reporter_username, target_type, target_id, target_label, category, reason)
    VALUES (_uid, COALESCE(_name, 'user'), 'message', _c.id, left('@' || COALESCE(_c.username, 'user') || ' (live chat)', 200), left(_category, 60), left(btrim(_reason), 1000))
    RETURNING id INTO _rid;
    INSERT INTO public.message_evidence (scope, message_id, event, actor_id, author_id, stream_id, prev_content, prev_attachment, reason, report_id, message_created_at)
    VALUES ('live', _c.id, 'reported', _uid, _c.user_id, _c.stream_id, _c.content,
            CASE WHEN _c.image_path IS NULL THEN NULL ELSE jsonb_build_object('path', _c.image_path) END, left(_category, 60), _rid, _c.created_at);
  ELSE
    RAISE EXCEPTION 'Unknown message type';
  END IF;
  RETURN _rid;
END $$;

-- Host and moderators see what happened in their show, never who reported and never removed text.
CREATE OR REPLACE FUNCTION public.stream_moderation_log(_stream uuid)
RETURNS TABLE (at timestamptz, kind text, actor_username text, target_username text, detail text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT (public.is_stream_staff(_stream, auth.uid()) OR public.is_staff_member(auth.uid())) THEN
    RAISE EXCEPTION 'Only the host and moderators can view this log';
  END IF;
  RETURN QUERY
    SELECT a.created_at, a.action, (SELECT p.username FROM public.profiles p WHERE p.id = a.by_user_id), a.target_username,
           CASE WHEN a.expires_at IS NOT NULL THEN 'until ' || to_char(a.expires_at, 'HH24:MI') ELSE NULL END
    FROM public.stream_chat_actions a WHERE a.stream_id = _stream
    UNION ALL
    SELECT e.created_at, 'comment_' || e.event,
           CASE WHEN e.event = 'reported' THEN NULL ELSE (SELECT p.username FROM public.profiles p WHERE p.id = e.actor_id) END,
           (SELECT p.username FROM public.profiles p WHERE p.id = e.author_id),
           CASE WHEN e.event = 'reported' THEN e.reason ELSE NULL END
    FROM public.message_evidence e WHERE e.scope = 'live' AND e.stream_id = _stream
    ORDER BY 1 DESC LIMIT 300;
END $$;

-- Retention: removes only evidence past its date and not on hold. Not scheduled by this change.
CREATE OR REPLACE FUNCTION public.purge_expired_message_evidence() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _n integer;
BEGIN
  DELETE FROM public.message_evidence WHERE retain_until < now() AND NOT legal_hold;
  GET DIAGNOSTICS _n = ROW_COUNT;
  RETURN _n;
END $$;

REVOKE ALL ON FUNCTION public.dm_edit(uuid, text), public.dm_unsend(uuid), public.dm_mark_read(uuid), public.dm_mark_delivered(),
  public.touch_presence(), public.dm_presence(uuid[]), public.chat_remove_message(uuid, text), public.chat_pin_message(uuid, boolean),
  public.report_message(text, uuid, text, text), public.stream_moderation_log(uuid), public.purge_expired_message_evidence()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dm_edit(uuid, text), public.dm_unsend(uuid), public.dm_mark_read(uuid), public.dm_mark_delivered(),
  public.touch_presence(), public.dm_presence(uuid[]), public.chat_remove_message(uuid, text), public.chat_pin_message(uuid, boolean),
  public.report_message(text, uuid, text, text), public.stream_moderation_log(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.purge_expired_message_evidence() TO service_role;

-- ===== 9. Attachment uploads (reads go only through the app's authorization check) =============
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'Message attachments upload to own folder') THEN
    CREATE POLICY "Message attachments upload to own folder" ON storage.objects FOR INSERT TO authenticated
      WITH CHECK (bucket_id = 'message-attachments' AND public.security_actor_active() AND (
        (storage.foldername(name))[1] = auth.uid()::text
        OR ((storage.foldername(name))[1] = 'live' AND (storage.foldername(name))[3] = auth.uid()::text)));
  END IF;
END $$;

-- ===== 10. Live updates for reactions ==========================================================
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'message_reactions') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.message_reactions;
  END IF;
END $$;
