-- Private calling inside Chat. Independent from public broadcasting: nothing here reads or writes
-- live_streams, and no call ever appears in Live discovery. Every rule (verification, privacy,
-- blocking, eight people, ten minutes, four-hour cooldown, 45-second ring) is decided here.

CREATE TABLE IF NOT EXISTS public.private_call_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  calling_enabled boolean NOT NULL DEFAULT true,
  allow_video boolean NOT NULL DEFAULT true,
  allow_group boolean NOT NULL DEFAULT true,
  require_verified boolean NOT NULL DEFAULT true,
  max_minutes integer NOT NULL DEFAULT 10,
  cooldown_minutes integer NOT NULL DEFAULT 240,
  max_participants integer NOT NULL DEFAULT 8,
  ring_seconds integer NOT NULL DEFAULT 45,
  max_simultaneous_calls integer NOT NULL DEFAULT 25,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
INSERT INTO public.private_call_settings(id) VALUES (true) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS public.private_call_settings_history (
  id bigserial PRIMARY KEY,
  changed_by uuid NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now(),
  before jsonb NOT NULL,
  after jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS public.private_call_prefs (
  user_id uuid PRIMARY KEY,
  who_can_call text NOT NULL DEFAULT 'messaging' CHECK (who_can_call IN ('messaging','following','mutual','accepted','nobody')),
  allow_voice boolean NOT NULL DEFAULT true,
  allow_video boolean NOT NULL DEFAULT true,
  allow_group boolean NOT NULL DEFAULT true,
  silence_calls boolean NOT NULL DEFAULT false,
  missed_call_notices boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.private_calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('voice','video')),
  group_id uuid,
  direct_peer_id uuid,
  status text NOT NULL DEFAULT 'ringing' CHECK (status IN ('ringing','active','ended')),
  end_reason text CHECK (end_reason IN ('completed','time_limit','unanswered','declined','cancelled')),
  max_minutes integer NOT NULL,
  cooldown_minutes integer NOT NULL,
  max_participants integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  connected_at timestamptz,
  ends_at timestamptz,
  ended_at timestamptz,
  video_requested_by uuid,
  video_requested_at timestamptz
);
CREATE INDEX IF NOT EXISTS private_calls_open_idx ON public.private_calls(status) WHERE status <> 'ended';
CREATE INDEX IF NOT EXISTS private_calls_group_idx ON public.private_calls(group_id, created_at DESC) WHERE group_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS private_calls_creator_idx ON public.private_calls(created_by, created_at DESC);

CREATE TABLE IF NOT EXISTS public.private_call_participants (
  call_id uuid NOT NULL REFERENCES public.private_calls(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  role text NOT NULL DEFAULT 'invitee' CHECK (role IN ('caller','invitee')),
  status text NOT NULL CHECK (status IN ('ringing','joined','declined','missed','left')),
  invited_by uuid,
  invite_count integer NOT NULL DEFAULT 1,
  silenced boolean NOT NULL DEFAULT false,
  invited_at timestamptz NOT NULL DEFAULT now(),
  ring_expires_at timestamptz,
  answered_at timestamptz,
  joined_at timestamptz,
  left_at timestamptz,
  last_seen_at timestamptz,
  session_id text,
  audio_track text,
  video_track text,
  audio_on boolean NOT NULL DEFAULT true,
  video_on boolean NOT NULL DEFAULT false,
  PRIMARY KEY (call_id, user_id)
);
CREATE INDEX IF NOT EXISTS private_call_participants_user_idx ON public.private_call_participants(user_id, invited_at DESC);
CREATE INDEX IF NOT EXISTS private_call_participants_live_idx ON public.private_call_participants(user_id) WHERE status IN ('ringing','joined');

CREATE TABLE IF NOT EXISTS public.private_call_cooldowns (
  user_id uuid PRIMARY KEY,
  until timestamptz NOT NULL,
  call_id uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.private_call_restrictions (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL,
  until timestamptz,
  reason text NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  lifted_at timestamptz,
  lifted_by uuid
);
CREATE INDEX IF NOT EXISTS private_call_restrictions_user_idx ON public.private_call_restrictions(user_id) WHERE lifted_at IS NULL;

CREATE TABLE IF NOT EXISTS public.private_call_events (
  id bigserial PRIMARY KEY,
  call_id uuid NOT NULL,
  user_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('connect_failed','media_error','permission_denied','reconnected')),
  detail text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS private_call_events_created_idx ON public.private_call_events(created_at DESC);

CREATE TABLE IF NOT EXISTS public.private_call_reports (
  id bigserial PRIMARY KEY,
  call_id uuid NOT NULL,
  reporter_id uuid NOT NULL,
  reported_id uuid NOT NULL,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by uuid,
  UNIQUE (call_id, reporter_id, reported_id)
);

-- Browsers read only their own preferences, their own calls and the people in them. Everything
-- else, and every change to a call, goes through the functions below.
ALTER TABLE public.private_call_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.private_call_settings_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.private_call_prefs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.private_calls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.private_call_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.private_call_cooldowns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.private_call_restrictions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.private_call_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.private_call_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.private_call_settings, public.private_call_settings_history, public.private_call_prefs, public.private_calls,
  public.private_call_participants, public.private_call_cooldowns, public.private_call_restrictions, public.private_call_events,
  public.private_call_reports FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.private_call_settings_history_id_seq, public.private_call_restrictions_id_seq,
  public.private_call_events_id_seq, public.private_call_reports_id_seq FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.private_call_settings, public.private_call_settings_history, public.private_call_prefs, public.private_calls,
  public.private_call_participants, public.private_call_cooldowns, public.private_call_restrictions, public.private_call_events,
  public.private_call_reports TO service_role;
GRANT SELECT, INSERT, UPDATE ON public.private_call_prefs TO authenticated;
GRANT SELECT ON public.private_calls, public.private_call_participants TO authenticated;

CREATE OR REPLACE FUNCTION public.private_call_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN RAISE EXCEPTION 'Calling records of this kind are permanent'; END $$;
DROP TRIGGER IF EXISTS private_call_settings_history_permanent ON public.private_call_settings_history;
CREATE TRIGGER private_call_settings_history_permanent BEFORE UPDATE OR DELETE ON public.private_call_settings_history
  FOR EACH ROW EXECUTE FUNCTION public.private_call_immutable();

-- Which calls the signed-in member belongs to (any outcome), and which of them they may still see the people of.
CREATE OR REPLACE FUNCTION public.private_call_ids() RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT call_id FROM public.private_call_participants WHERE user_id = auth.uid() $$;
CREATE OR REPLACE FUNCTION public.private_call_open_ids() RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT p.call_id FROM public.private_call_participants p JOIN public.private_calls c ON c.id = p.call_id
  WHERE p.user_id = auth.uid() AND p.status IN ('ringing','joined','left','missed') AND c.status <> 'ended' $$;

DROP POLICY IF EXISTS "Members manage their own calling preferences" ON public.private_call_prefs;
DROP POLICY IF EXISTS "Members read their own calling preferences" ON public.private_call_prefs;
DROP POLICY IF EXISTS "Members create their own calling preferences" ON public.private_call_prefs;
DROP POLICY IF EXISTS "Members change their own calling preferences" ON public.private_call_prefs;
CREATE POLICY "Members read their own calling preferences" ON public.private_call_prefs FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY "Members create their own calling preferences" ON public.private_call_prefs FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY "Members change their own calling preferences" ON public.private_call_prefs FOR UPDATE TO authenticated USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "Members read their own calls" ON public.private_calls;
CREATE POLICY "Members read their own calls" ON public.private_calls FOR SELECT TO authenticated USING (id IN (SELECT public.private_call_ids()));
DROP POLICY IF EXISTS "Members read the people in their open calls" ON public.private_call_participants;
CREATE POLICY "Members read the people in their open calls" ON public.private_call_participants FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR call_id IN (SELECT public.private_call_open_ids()));

-- ── Internal steps (browsers cannot run these) ──────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public._private_call_restricted(_user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.private_call_restrictions r WHERE r.user_id = _user AND r.lifted_at IS NULL AND (r.until IS NULL OR r.until > now())) $$;

CREATE OR REPLACE FUNCTION public._private_call_busy(_user uuid, _except uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.private_call_participants p JOIN public.private_calls c ON c.id = p.call_id
    WHERE p.user_id = _user AND p.status IN ('ringing','joined') AND c.status <> 'ended' AND c.id IS DISTINCT FROM _except) $$;

CREATE OR REPLACE FUNCTION public._private_call_cooling(_user uuid, _except uuid) RETURNS timestamptz LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT d.until FROM public.private_call_cooldowns d WHERE d.user_id = _user AND d.until > now() AND d.call_id IS DISTINCT FROM _except $$;

-- Why _callee cannot be called by _caller, or NULL when they can. The caller is only ever told
-- "busy" or "unavailable", so a privacy choice or a block is never revealed.
CREATE OR REPLACE FUNCTION public._private_call_refusal(_caller uuid, _callee uuid, _kind text, _group uuid) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE s public.private_call_settings%ROWTYPE; pr public.private_call_prefs%ROWTYPE; follows_me boolean; mutual boolean; accepted boolean; ok boolean;
BEGIN
  SELECT * INTO s FROM public.private_call_settings WHERE id;
  IF _callee IS NULL OR _callee = _caller OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = _callee) THEN RETURN 'unavailable'; END IF;
  IF public.comm_users_blocked(_caller, _callee) THEN RETURN 'unavailable'; END IF;
  IF s.require_verified AND NOT public.is_server_age_verified(_callee) THEN RETURN 'unavailable'; END IF;
  IF public._private_call_restricted(_callee) THEN RETURN 'unavailable'; END IF;
  SELECT * INTO pr FROM public.private_call_prefs WHERE user_id = _callee;
  IF NOT FOUND THEN pr.who_can_call := 'messaging'; pr.allow_voice := true; pr.allow_video := true; pr.allow_group := true; END IF;
  IF (_kind = 'voice' AND NOT pr.allow_voice) OR (_kind = 'video' AND NOT pr.allow_video) OR (_group IS NOT NULL AND NOT pr.allow_group) THEN RETURN 'unavailable'; END IF;
  IF _group IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.chat_group_members m JOIN public.chat_groups g ON g.id = m.group_id
      WHERE m.group_id = _group AND m.user_id = _callee AND m.status = 'active' AND g.closed_at IS NULL) THEN RETURN 'unavailable'; END IF;
  follows_me := EXISTS (SELECT 1 FROM public.follows WHERE follower_id = _callee AND followee_id = _caller);
  mutual := follows_me AND EXISTS (SELECT 1 FROM public.follows WHERE follower_id = _caller AND followee_id = _callee);
  accepted := _group IS NOT NULL
    OR EXISTS (SELECT 1 FROM public.message_requests r WHERE r.status = 'accepted'
         AND ((r.sender_id = _caller AND r.recipient_id = _callee) OR (r.sender_id = _callee AND r.recipient_id = _caller)))
    OR EXISTS (SELECT 1 FROM public.direct_messages d WHERE d.sender_id = _callee AND d.recipient_id = _caller);
  ok := CASE pr.who_can_call WHEN 'messaging' THEN mutual OR accepted WHEN 'following' THEN follows_me
          WHEN 'mutual' THEN mutual WHEN 'accepted' THEN accepted ELSE false END;
  IF NOT ok THEN RETURN 'unavailable'; END IF;
  IF public._private_call_cooling(_callee, NULL) IS NOT NULL THEN RETURN 'unavailable'; END IF;
  IF public._private_call_busy(_callee, NULL) THEN RETURN 'busy'; END IF;
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public._private_call_cool(_user uuid, _call uuid, _minutes integer) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF _minutes IS NULL OR _minutes <= 0 THEN RETURN; END IF;
  INSERT INTO public.private_call_cooldowns AS d (user_id, until, call_id) VALUES (_user, now() + make_interval(mins => _minutes), _call)
  ON CONFLICT (user_id) DO UPDATE SET until = GREATEST(d.until, EXCLUDED.until), call_id = EXCLUDED.call_id, updated_at = now();
END $$;

CREATE OR REPLACE FUNCTION public._private_call_missed(_call public.private_calls, _user uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE who text;
BEGIN
  -- A notice must never stop a call from closing.
  BEGIN
    IF COALESCE((SELECT missed_call_notices FROM public.private_call_prefs WHERE user_id = _user), true) THEN
      SELECT username INTO who FROM public.profiles WHERE id = _call.created_by;
      PERFORM public.notify_user(_user_id := _user, _type := 'message', _category := 'social',
        _body := '📞 Missed ' || CASE WHEN _call.group_id IS NOT NULL THEN 'group ' ELSE '' END || _call.kind || ' call from @' || COALESCE(who, 'member'),
        _link := CASE WHEN _call.group_id IS NOT NULL THEN '/messages/group/' || _call.group_id ELSE '/messages/' || _call.created_by END);
    END IF;
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
END $$;

-- Brings one call up to date: ends rings after 45 seconds, drops people whose connection has been
-- gone for 75 seconds, ends the call at its time limit or when nobody is left to talk to, and
-- starts the cooldown for everyone who was connected.
CREATE OR REPLACE FUNCTION public._private_call_settle(_call uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE c public.private_calls%ROWTYPE; p record; joined integer; ringing integer; reason text;
BEGIN
  SELECT * INTO c FROM public.private_calls WHERE id = _call FOR UPDATE;
  IF NOT FOUND OR c.status = 'ended' THEN RETURN; END IF;
  FOR p IN UPDATE public.private_call_participants SET status = 'missed', left_at = now()
      WHERE call_id = _call AND status = 'ringing' AND ring_expires_at <= now() RETURNING user_id LOOP
    PERFORM public._private_call_missed(c, p.user_id);
  END LOOP;
  FOR p IN UPDATE public.private_call_participants SET status = 'left', left_at = now(), session_id = NULL, audio_track = NULL, video_track = NULL
      WHERE call_id = _call AND status = 'joined' AND last_seen_at < now() - interval '75 seconds' RETURNING user_id LOOP
    IF c.connected_at IS NOT NULL THEN PERFORM public._private_call_cool(p.user_id, _call, c.cooldown_minutes); END IF;
  END LOOP;
  SELECT count(*) FILTER (WHERE status = 'joined'), count(*) FILTER (WHERE status = 'ringing') INTO joined, ringing
    FROM public.private_call_participants WHERE call_id = _call;
  IF c.ends_at IS NOT NULL AND now() >= c.ends_at THEN reason := 'time_limit';
  ELSIF joined = 0 THEN reason := CASE WHEN c.connected_at IS NULL THEN 'cancelled' ELSE 'completed' END;
  ELSIF joined = 1 AND ringing = 0 THEN
    reason := CASE WHEN c.connected_at IS NOT NULL THEN 'completed'
      WHEN EXISTS (SELECT 1 FROM public.private_call_participants WHERE call_id = _call AND status = 'declined') THEN 'declined' ELSE 'unanswered' END;
  END IF;
  IF reason IS NULL THEN RETURN; END IF;
  FOR p IN UPDATE public.private_call_participants SET status = 'missed', left_at = now()
      WHERE call_id = _call AND status = 'ringing' RETURNING user_id LOOP
    PERFORM public._private_call_missed(c, p.user_id);
  END LOOP;
  FOR p IN UPDATE public.private_call_participants SET status = 'left', left_at = now(), session_id = NULL, audio_track = NULL, video_track = NULL
      WHERE call_id = _call AND status = 'joined' RETURNING user_id LOOP
    IF c.connected_at IS NOT NULL THEN PERFORM public._private_call_cool(p.user_id, _call, c.cooldown_minutes); END IF;
  END LOOP;
  UPDATE public.private_calls SET status = 'ended', ended_at = now(), end_reason = reason, video_requested_by = NULL, video_requested_at = NULL WHERE id = _call;
END $$;

-- Closes calls whose people have all gone (closed tab, lost phone), so nothing stays open by accident.
CREATE OR REPLACE FUNCTION public._private_calls_sweep(_only_user uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE r record;
BEGIN
  FOR r IN SELECT c.id FROM public.private_calls c WHERE c.status <> 'ended'
      AND (_only_user IS NULL OR EXISTS (SELECT 1 FROM public.private_call_participants m WHERE m.call_id = c.id AND m.user_id = _only_user))
      AND ((c.ends_at IS NOT NULL AND c.ends_at <= now())
        OR EXISTS (SELECT 1 FROM public.private_call_participants m WHERE m.call_id = c.id
             AND ((m.status = 'ringing' AND m.ring_expires_at <= now()) OR (m.status = 'joined' AND m.last_seen_at < now() - interval '75 seconds')))
        OR NOT EXISTS (SELECT 1 FROM public.private_call_participants m WHERE m.call_id = c.id AND m.status = 'joined'))
      ORDER BY c.id LOOP
    PERFORM public._private_call_settle(r.id);
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public._private_call_state(_call uuid, _me uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT jsonb_build_object('call_id', c.id, 'kind', c.kind, 'status', c.status, 'end_reason', c.end_reason, 'group_id', c.group_id,
    'created_by', c.created_by, 'connected_at', c.connected_at, 'ends_at', c.ends_at, 'ended_at', c.ended_at, 'now', now(),
    'max_participants', c.max_participants, 'video_requested_by', c.video_requested_by,
    'my_status', (SELECT status FROM public.private_call_participants WHERE call_id = c.id AND user_id = _me))
  FROM public.private_calls c WHERE c.id = _call $$;

-- ── What members can do ─────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.private_call_status() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE me uuid := auth.uid(); s public.private_call_settings%ROWTYPE; live jsonb;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Sign in to use calling' USING ERRCODE = '42501'; END IF;
  PERFORM public._private_calls_sweep(me);
  SELECT * INTO s FROM public.private_call_settings WHERE id;
  SELECT jsonb_agg(jsonb_build_object('call_id', c.id, 'kind', c.kind, 'group_id', c.group_id, 'group_name', g.name, 'my_status', p.status,
      'silenced', p.silenced, 'ring_expires_at', p.ring_expires_at, 'caller_id', c.created_by, 'caller_username', pf.username,
      'caller_avatar', pf.avatar_url, 'people', (SELECT count(*) FROM public.private_call_participants x WHERE x.call_id = c.id AND x.status IN ('ringing','joined')))
      ORDER BY p.invited_at)
    INTO live FROM public.private_call_participants p JOIN public.private_calls c ON c.id = p.call_id
    LEFT JOIN public.profiles pf ON pf.id = COALESCE(p.invited_by, c.created_by) LEFT JOIN public.chat_groups g ON g.id = c.group_id
    WHERE p.user_id = me AND p.status IN ('ringing','joined') AND c.status <> 'ended';
  RETURN jsonb_build_object('enabled', s.calling_enabled, 'allow_video', s.allow_video, 'allow_group', s.allow_group,
    'verified', (NOT s.require_verified) OR public.is_server_age_verified(me), 'restricted', public._private_call_restricted(me),
    'cooldown_until', public._private_call_cooling(me, NULL), 'now', now(), 'max_minutes', s.max_minutes, 'cooldown_minutes', s.cooldown_minutes,
    'max_participants', s.max_participants, 'ring_seconds', s.ring_seconds, 'live', COALESCE(live, '[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION public.private_call_start(_kind text, _peer uuid, _group uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE me uuid := auth.uid(); s public.private_call_settings%ROWTYPE; cid uuid; t record; why text; invited uuid[] := '{}'; refused jsonb := '[]'::jsonb; busy boolean := false;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Sign in to use calling' USING ERRCODE = '42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('private_call:' || me::text, 0));
  PERFORM public._private_calls_sweep(NULL);
  SELECT * INTO s FROM public.private_call_settings WHERE id;
  IF _kind IS NULL OR _kind NOT IN ('voice','video') THEN RAISE EXCEPTION 'Choose a voice or video call'; END IF;
  IF (_peer IS NULL) = (_group IS NULL) THEN RAISE EXCEPTION 'Choose one person or one group to call'; END IF;
  IF NOT s.calling_enabled THEN RAISE EXCEPTION 'Calling is switched off right now'; END IF;
  IF _kind = 'video' AND NOT s.allow_video THEN RAISE EXCEPTION 'Video calls are paused right now'; END IF;
  IF _group IS NOT NULL AND NOT s.allow_group THEN RAISE EXCEPTION 'Group calls are paused right now'; END IF;
  IF s.require_verified AND NOT public.is_server_age_verified(me) THEN RAISE EXCEPTION 'Only verified members can make calls'; END IF;
  IF public._private_call_restricted(me) THEN RAISE EXCEPTION 'Calling is restricted on your account'; END IF;
  IF public._private_call_cooling(me, NULL) IS NOT NULL THEN RAISE EXCEPTION 'You can call again after your cooldown ends'; END IF;
  IF public._private_call_busy(me, NULL) THEN RAISE EXCEPTION 'You are already in a call'; END IF;
  IF (SELECT count(*) FROM public.private_calls WHERE status <> 'ended') >= s.max_simultaneous_calls THEN
    RAISE EXCEPTION 'Calling is busy right now. Please try again shortly'; END IF;
  IF _group IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.chat_group_members m JOIN public.chat_groups g ON g.id = m.group_id
      WHERE m.group_id = _group AND m.user_id = me AND m.status = 'active' AND g.closed_at IS NULL) THEN
    RAISE EXCEPTION 'Only members of this group can call it' USING ERRCODE = '42501'; END IF;
  -- Repeated unanswered calls to the same person or group are refused for a while.
  IF (SELECT count(*) FROM public.private_calls c WHERE c.created_by = me AND c.connected_at IS NULL AND c.created_at > now() - interval '30 minutes'
        AND c.group_id IS NOT DISTINCT FROM _group AND c.direct_peer_id IS NOT DISTINCT FROM _peer) >= 3 THEN
    RAISE EXCEPTION 'Please wait a while before calling again'; END IF;
  INSERT INTO public.private_calls(created_by, kind, group_id, direct_peer_id, max_minutes, cooldown_minutes, max_participants)
    VALUES (me, _kind, _group, _peer, s.max_minutes, s.cooldown_minutes, s.max_participants) RETURNING id INTO cid;
  INSERT INTO public.private_call_participants(call_id, user_id, role, status, answered_at, joined_at, last_seen_at, video_on)
    VALUES (cid, me, 'caller', 'joined', now(), now(), now(), false);
  FOR t IN SELECT x.user_id FROM (
      SELECT _peer AS user_id, now() AS joined_at WHERE _group IS NULL
      UNION ALL SELECT m.user_id, m.joined_at FROM public.chat_group_members m WHERE _group IS NOT NULL AND m.group_id = _group AND m.status = 'active' AND m.user_id <> me) x
      ORDER BY x.joined_at NULLS LAST, x.user_id LOOP
    why := public._private_call_refusal(me, t.user_id, _kind, _group);
    IF why IS NULL AND COALESCE(array_length(invited, 1), 0) >= s.max_participants - 1 THEN why := 'full'; END IF;
    IF why IS NULL THEN
      INSERT INTO public.private_call_participants(call_id, user_id, role, status, invited_by, silenced, ring_expires_at)
        VALUES (cid, t.user_id, 'invitee', 'ringing', me,
          COALESCE((SELECT silence_calls FROM public.private_call_prefs WHERE user_id = t.user_id), false), now() + make_interval(secs => s.ring_seconds));
      invited := invited || t.user_id;
    ELSE
      busy := busy OR why = 'busy';
      refused := refused || jsonb_build_object('id', t.user_id, 'reason', why);
    END IF;
  END LOOP;
  IF COALESCE(array_length(invited, 1), 0) = 0 THEN
    RAISE EXCEPTION '%', CASE WHEN _group IS NOT NULL THEN 'Nobody in this group can be called right now'
      WHEN busy THEN 'This member is on another call' ELSE 'This member cannot be called right now' END;
  END IF;
  RETURN jsonb_build_object('call_id', cid, 'invited', to_jsonb(invited), 'refused', refused);
END $$;

CREATE OR REPLACE FUNCTION public.private_call_answer(_call uuid, _accept boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE me uuid := auth.uid(); c public.private_calls%ROWTYPE; p public.private_call_participants%ROWTYPE; s public.private_call_settings%ROWTYPE;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Sign in to use calling' USING ERRCODE = '42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('private_call:' || me::text, 0));
  PERFORM 1 FROM public.private_calls WHERE id = _call FOR UPDATE;
  PERFORM public._private_call_settle(_call);
  SELECT * INTO c FROM public.private_calls WHERE id = _call;
  SELECT * INTO p FROM public.private_call_participants WHERE call_id = _call AND user_id = me;
  IF c.id IS NULL OR p.user_id IS NULL THEN RAISE EXCEPTION 'Call not found' USING ERRCODE = '42501'; END IF;
  IF NOT COALESCE(_accept, false) THEN
    IF c.status <> 'ended' AND p.status = 'ringing' THEN
      UPDATE public.private_call_participants SET status = 'declined', answered_at = now(), left_at = now() WHERE call_id = _call AND user_id = me;
      PERFORM public._private_call_settle(_call);
    END IF;
    RETURN public._private_call_state(_call, me);
  END IF;
  IF c.status = 'ended' THEN RAISE EXCEPTION 'This call has ended'; END IF;
  IF p.status = 'joined' THEN
    UPDATE public.private_call_participants SET last_seen_at = now() WHERE call_id = _call AND user_id = me;
    RETURN public._private_call_state(_call, me);
  END IF;
  SELECT * INTO s FROM public.private_call_settings WHERE id;
  IF NOT s.calling_enabled THEN RAISE EXCEPTION 'Calling is switched off right now'; END IF;
  IF s.require_verified AND NOT public.is_server_age_verified(me) THEN RAISE EXCEPTION 'Only verified members can join calls'; END IF;
  IF public._private_call_restricted(me) THEN RAISE EXCEPTION 'Calling is restricted on your account'; END IF;
  IF public.comm_users_blocked(me, c.created_by) THEN RAISE EXCEPTION 'Call not found' USING ERRCODE = '42501'; END IF;
  IF public._private_call_cooling(me, _call) IS NOT NULL THEN RAISE EXCEPTION 'You can join calls again after your cooldown ends'; END IF;
  IF public._private_call_busy(me, _call) THEN RAISE EXCEPTION 'You are already in a call'; END IF;
  IF (SELECT count(*) FROM public.private_call_participants WHERE call_id = _call AND status = 'joined') >= c.max_participants THEN
    RAISE EXCEPTION 'This call is full'; END IF;
  UPDATE public.private_call_participants SET status = 'joined', answered_at = COALESCE(answered_at, now()), joined_at = COALESCE(joined_at, now()),
    left_at = NULL, last_seen_at = now(), session_id = NULL, audio_track = NULL, video_track = NULL, audio_on = true, video_on = false
    WHERE call_id = _call AND user_id = me;
  -- The ten minutes start when the first person answers, and are never restarted.
  IF c.connected_at IS NULL THEN
    UPDATE public.private_calls SET status = 'active', connected_at = now(), ends_at = now() + make_interval(mins => max_minutes) WHERE id = _call;
  END IF;
  RETURN public._private_call_state(_call, me);
END $$;

CREATE OR REPLACE FUNCTION public.private_call_invite(_call uuid, _user uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE me uuid := auth.uid(); c public.private_calls%ROWTYPE; s public.private_call_settings%ROWTYPE; why text; old public.private_call_participants%ROWTYPE;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Sign in to use calling' USING ERRCODE = '42501'; END IF;
  SELECT * INTO c FROM public.private_calls WHERE id = _call FOR UPDATE;
  PERFORM public._private_call_settle(_call);
  SELECT * INTO c FROM public.private_calls WHERE id = _call;
  IF c.id IS NULL OR c.status = 'ended' OR NOT EXISTS (SELECT 1 FROM public.private_call_participants WHERE call_id = _call AND user_id = me AND status = 'joined') THEN
    RAISE EXCEPTION 'Only people in this call can invite others' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM public.private_call_settings WHERE id;
  IF NOT s.allow_group THEN RAISE EXCEPTION 'Adding people is paused right now'; END IF;
  IF (SELECT count(*) FROM public.private_call_participants WHERE call_id = _call AND status IN ('ringing','joined')) >= c.max_participants THEN
    RAISE EXCEPTION 'This call is full'; END IF;
  SELECT * INTO old FROM public.private_call_participants WHERE call_id = _call AND user_id = _user;
  IF old.status IN ('ringing','joined') THEN RAISE EXCEPTION 'This member is already in the call'; END IF;
  IF old.invite_count >= 2 THEN RAISE EXCEPTION 'This member was already invited to this call'; END IF;
  why := public._private_call_refusal(me, _user, c.kind, c.group_id);
  -- Everyone already in the call must also be free of blocks with the new person.
  IF why IS NULL AND EXISTS (SELECT 1 FROM public.private_call_participants m WHERE m.call_id = _call AND m.status = 'joined' AND public.comm_users_blocked(m.user_id, _user)) THEN why := 'unavailable'; END IF;
  IF why IS NOT NULL THEN RAISE EXCEPTION '%', CASE why WHEN 'busy' THEN 'This member is on another call' ELSE 'This member cannot be called right now' END; END IF;
  INSERT INTO public.private_call_participants AS m (call_id, user_id, role, status, invited_by, silenced, ring_expires_at)
    VALUES (_call, _user, 'invitee', 'ringing', me, COALESCE((SELECT silence_calls FROM public.private_call_prefs WHERE user_id = _user), false), now() + make_interval(secs => s.ring_seconds))
  ON CONFLICT (call_id, user_id) DO UPDATE SET status = 'ringing', invited_by = EXCLUDED.invited_by, invite_count = m.invite_count + 1,
    silenced = EXCLUDED.silenced, invited_at = now(), ring_expires_at = EXCLUDED.ring_expires_at, left_at = NULL;
  RETURN jsonb_build_object('invited', _user);
END $$;

CREATE OR REPLACE FUNCTION public.private_call_leave(_call uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE me uuid := auth.uid(); c public.private_calls%ROWTYPE; st text;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Sign in to use calling' USING ERRCODE = '42501'; END IF;
  SELECT * INTO c FROM public.private_calls WHERE id = _call FOR UPDATE;
  SELECT status INTO st FROM public.private_call_participants WHERE call_id = _call AND user_id = me;
  IF c.id IS NULL OR st IS NULL THEN RAISE EXCEPTION 'Call not found' USING ERRCODE = '42501'; END IF;
  IF c.status <> 'ended' THEN
    IF st = 'ringing' THEN
      UPDATE public.private_call_participants SET status = 'declined', answered_at = now(), left_at = now() WHERE call_id = _call AND user_id = me;
    ELSIF st = 'joined' THEN
      UPDATE public.private_call_participants SET status = 'left', left_at = now(), session_id = NULL, audio_track = NULL, video_track = NULL WHERE call_id = _call AND user_id = me;
      IF c.connected_at IS NOT NULL THEN PERFORM public._private_call_cool(me, _call, c.cooldown_minutes); END IF;
    END IF;
    PERFORM public._private_call_settle(_call);
  END IF;
  RETURN public._private_call_state(_call, me);
END $$;

-- Tells the others where this member's sound and picture can be picked up. Picture is refused in a voice call.
CREATE OR REPLACE FUNCTION public.private_call_publish(_call uuid, _session text, _audio text, _video text, _audio_on boolean, _video_on boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE me uuid := auth.uid(); c public.private_calls%ROWTYPE;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Sign in to use calling' USING ERRCODE = '42501'; END IF;
  SELECT * INTO c FROM public.private_calls WHERE id = _call;
  IF c.id IS NULL OR c.status = 'ended' OR (c.ends_at IS NOT NULL AND c.ends_at <= now())
     OR NOT EXISTS (SELECT 1 FROM public.private_call_participants WHERE call_id = _call AND user_id = me AND status = 'joined') THEN
    RAISE EXCEPTION 'This call has ended'; END IF;
  IF (_session IS NOT NULL AND _session !~ '^[A-Za-z0-9_-]{1,128}$') OR (_audio IS NOT NULL AND _audio !~ '^[A-Za-z0-9_-]{1,64}$')
     OR (_video IS NOT NULL AND _video !~ '^[A-Za-z0-9_-]{1,64}$') THEN RAISE EXCEPTION 'Invalid connection details'; END IF;
  IF c.kind = 'voice' AND (_video IS NOT NULL OR COALESCE(_video_on, false)) THEN RAISE EXCEPTION 'Video needs the other person''s agreement first'; END IF;
  UPDATE public.private_call_participants SET session_id = COALESCE(_session, session_id),
    audio_track = CASE WHEN _session IS NULL THEN audio_track ELSE _audio END, video_track = CASE WHEN _session IS NULL THEN video_track ELSE _video END,
    audio_on = COALESCE(_audio_on, audio_on), video_on = COALESCE(_video_on, video_on), last_seen_at = now()
    WHERE call_id = _call AND user_id = me;
  RETURN public._private_call_state(_call, me);
END $$;

CREATE OR REPLACE FUNCTION public.private_call_heartbeat(_call uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE me uuid := auth.uid();
BEGIN
  IF me IS NULL OR NOT EXISTS (SELECT 1 FROM public.private_call_participants WHERE call_id = _call AND user_id = me) THEN
    RAISE EXCEPTION 'Call not found' USING ERRCODE = '42501'; END IF;
  UPDATE public.private_call_participants SET last_seen_at = now() WHERE call_id = _call AND user_id = me AND status = 'joined';
  PERFORM public._private_call_settle(_call);
  RETURN public._private_call_state(_call, me);
END $$;

CREATE OR REPLACE FUNCTION public.private_call_request_video(_call uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE me uuid := auth.uid(); c public.private_calls%ROWTYPE;
BEGIN
  SELECT * INTO c FROM public.private_calls WHERE id = _call FOR UPDATE;
  IF me IS NULL OR c.id IS NULL OR c.status <> 'active' OR NOT EXISTS (SELECT 1 FROM public.private_call_participants WHERE call_id = _call AND user_id = me AND status = 'joined') THEN
    RAISE EXCEPTION 'Call not found' USING ERRCODE = '42501'; END IF;
  IF c.kind = 'video' THEN RETURN public._private_call_state(_call, me); END IF;
  IF NOT (SELECT allow_video FROM public.private_call_settings WHERE id) THEN RAISE EXCEPTION 'Video calls are paused right now'; END IF;
  IF c.video_requested_at IS NOT NULL AND c.video_requested_at > now() - interval '30 seconds' THEN RAISE EXCEPTION 'A video request is already waiting for an answer'; END IF;
  UPDATE public.private_calls SET video_requested_by = me, video_requested_at = now() WHERE id = _call;
  RETURN public._private_call_state(_call, me);
END $$;

CREATE OR REPLACE FUNCTION public.private_call_answer_video(_call uuid, _accept boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE me uuid := auth.uid(); c public.private_calls%ROWTYPE;
BEGIN
  SELECT * INTO c FROM public.private_calls WHERE id = _call FOR UPDATE;
  IF me IS NULL OR c.id IS NULL OR c.status <> 'active' OR c.video_requested_by IS NULL OR c.video_requested_by = me
     OR NOT EXISTS (SELECT 1 FROM public.private_call_participants WHERE call_id = _call AND user_id = me AND status = 'joined') THEN
    RAISE EXCEPTION 'There is no video request to answer' USING ERRCODE = '42501'; END IF;
  IF COALESCE(_accept, false) AND NOT COALESCE((SELECT allow_video FROM public.private_call_prefs WHERE user_id = me), true) THEN
    RAISE EXCEPTION 'Your calling privacy does not allow video calls'; END IF;
  UPDATE public.private_calls SET kind = CASE WHEN COALESCE(_accept, false) THEN 'video' ELSE kind END, video_requested_by = NULL, video_requested_at = NULL WHERE id = _call;
  RETURN public._private_call_state(_call, me);
END $$;

CREATE OR REPLACE FUNCTION public.private_call_history(_peer uuid, _group uuid, _limit integer) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE me uuid := auth.uid(); out jsonb;
BEGIN
  IF me IS NULL OR (_peer IS NULL) = (_group IS NULL) THEN RAISE EXCEPTION 'Call history needs one conversation' USING ERRCODE = '42501'; END IF;
  SELECT jsonb_agg(q.item ORDER BY (q.item->>'created_at') DESC) INTO out FROM (
    SELECT jsonb_build_object('call_id', c.id, 'kind', c.kind, 'status', c.status, 'end_reason', c.end_reason, 'created_by', c.created_by,
      'created_at', c.created_at, 'connected_at', c.connected_at, 'ended_at', c.ended_at, 'my_status', p.status, 'i_joined', p.joined_at IS NOT NULL,
      'seconds', CASE WHEN c.connected_at IS NOT NULL AND c.ended_at IS NOT NULL THEN GREATEST(0, round(extract(epoch FROM c.ended_at - c.connected_at)))::int END) AS item
    FROM public.private_calls c JOIN public.private_call_participants p ON p.call_id = c.id AND p.user_id = me
    WHERE (_group IS NOT NULL AND c.group_id = _group)
       OR (_group IS NULL AND c.group_id IS NULL AND EXISTS (SELECT 1 FROM public.private_call_participants o WHERE o.call_id = c.id AND o.user_id = _peer))
    ORDER BY c.created_at DESC LIMIT LEAST(GREATEST(COALESCE(_limit, 30), 1), 100)) q;
  RETURN COALESCE(out, '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.private_call_log_event(_call uuid, _kind text, _detail text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE me uuid := auth.uid();
BEGIN
  IF me IS NULL OR NOT EXISTS (SELECT 1 FROM public.private_call_participants WHERE call_id = _call AND user_id = me) THEN RETURN; END IF;
  IF _kind NOT IN ('connect_failed','media_error','permission_denied','reconnected') THEN RETURN; END IF;
  IF (SELECT count(*) FROM public.private_call_events WHERE call_id = _call AND user_id = me) >= 20 THEN RETURN; END IF;
  INSERT INTO public.private_call_events(call_id, user_id, kind, detail) VALUES (_call, me, _kind, left(_detail, 200));
END $$;

CREATE OR REPLACE FUNCTION public.private_call_report(_call uuid, _user uuid, _reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE me uuid := auth.uid();
BEGIN
  IF me IS NULL OR _user = me OR length(trim(COALESCE(_reason, ''))) < 3
     OR (SELECT count(*) FROM public.private_call_participants WHERE call_id = _call AND user_id IN (me, _user)) <> 2 THEN
    RAISE EXCEPTION 'You can only report someone from a call you were both part of' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.private_call_reports(call_id, reporter_id, reported_id, reason) VALUES (_call, me, _user, left(trim(_reason), 500))
  ON CONFLICT (call_id, reporter_id, reported_id) DO NOTHING;
END $$;

-- ── Owner and staff ─────────────────────────────────────────────────────────────────────────
-- Counts and settings only. Nothing here can listen to, watch or record a call: no sound or picture is ever stored.
CREATE OR REPLACE FUNCTION public.private_call_overview() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE me uuid := auth.uid(); is_owner boolean; s public.private_call_settings%ROWTYPE; since timestamptz := now() - interval '30 days';
BEGIN
  is_owner := public.has_role(me, 'owner');
  IF NOT (is_owner OR public.has_role(me, 'admin')) THEN RAISE EXCEPTION 'Owner or Admin access required' USING ERRCODE = '42501'; END IF;
  PERFORM public._private_calls_sweep(NULL);
  SELECT * INTO s FROM public.private_call_settings WHERE id;
  RETURN jsonb_build_object('is_owner', is_owner, 'settings', to_jsonb(s),
    'active_calls', (SELECT count(*) FROM public.private_calls WHERE status <> 'ended'),
    'connected_people', (SELECT count(*) FROM public.private_call_participants p JOIN public.private_calls c ON c.id = p.call_id WHERE c.status <> 'ended' AND p.status = 'joined'),
    'voice_calls', (SELECT count(*) FROM public.private_calls WHERE created_at >= since AND kind = 'voice'),
    'video_calls', (SELECT count(*) FROM public.private_calls WHERE created_at >= since AND kind = 'video'),
    'group_calls', (SELECT count(*) FROM public.private_calls WHERE created_at >= since AND group_id IS NOT NULL),
    'connected_calls', (SELECT count(*) FROM public.private_calls WHERE created_at >= since AND connected_at IS NOT NULL),
    'unanswered_calls', (SELECT count(*) FROM public.private_calls WHERE created_at >= since AND status = 'ended' AND connected_at IS NULL),
    'average_seconds', (SELECT COALESCE(round(avg(extract(epoch FROM ended_at - connected_at))), 0) FROM public.private_calls WHERE created_at >= since AND connected_at IS NOT NULL AND ended_at IS NOT NULL),
    'failed_connections', (SELECT count(*) FROM public.private_call_events WHERE created_at >= since AND kind = 'connect_failed'),
    'technical_errors', (SELECT count(*) FROM public.private_call_events WHERE created_at >= since AND kind IN ('media_error','permission_denied')),
    -- Estimate only: about 0.3 MB a minute for each person's sound and 7.5 MB a minute for each person's picture, sent to every other person in the call.
    'estimated_megabytes', (SELECT COALESCE(round(sum(q.minutes * q.others * CASE WHEN q.kind = 'video' THEN 7.8 ELSE 0.3 END)), 0) FROM (
        SELECT c.kind, extract(epoch FROM COALESCE(p.left_at, c.ended_at, now()) - GREATEST(p.joined_at, c.connected_at)) / 60.0 AS minutes,
          GREATEST((SELECT count(*) FROM public.private_call_participants o WHERE o.call_id = c.id AND o.joined_at IS NOT NULL) - 1, 1) AS others
        FROM public.private_calls c JOIN public.private_call_participants p ON p.call_id = c.id
        WHERE c.created_at >= since AND c.connected_at IS NOT NULL AND p.joined_at IS NOT NULL) q WHERE q.minutes > 0),
    'open_reports', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', r.id, 'call_id', r.call_id, 'created_at', r.created_at, 'reason', r.reason,
        'reporter', (SELECT username FROM public.profiles WHERE id = r.reporter_id), 'reported_id', r.reported_id,
        'reported', (SELECT username FROM public.profiles WHERE id = r.reported_id)) ORDER BY r.created_at DESC), '[]'::jsonb)
      FROM public.private_call_reports r WHERE r.reviewed_at IS NULL),
    'restrictions', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', r.id, 'user_id', r.user_id, 'username', (SELECT username FROM public.profiles WHERE id = r.user_id),
        'until', r.until, 'reason', r.reason, 'created_at', r.created_at) ORDER BY r.created_at DESC), '[]'::jsonb)
      FROM public.private_call_restrictions r WHERE r.lifted_at IS NULL AND (r.until IS NULL OR r.until > now())),
    'changes', CASE WHEN is_owner THEN (SELECT COALESCE(jsonb_agg(to_jsonb(h) || jsonb_build_object('by', (SELECT username FROM public.profiles WHERE id = h.changed_by)) ORDER BY h.changed_at DESC), '[]'::jsonb)
      FROM (SELECT * FROM public.private_call_settings_history ORDER BY changed_at DESC LIMIT 20) h) ELSE '[]'::jsonb END);
END $$;

CREATE OR REPLACE FUNCTION public.owner_set_private_call_settings(_calling_enabled boolean, _allow_video boolean, _allow_group boolean, _require_verified boolean,
  _max_minutes integer, _cooldown_minutes integer, _max_participants integer, _max_simultaneous_calls integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE before jsonb; after jsonb;
BEGIN
  IF NOT public.has_role(auth.uid(), 'owner') THEN RAISE EXCEPTION 'Owner access required' USING ERRCODE = '42501'; END IF;
  IF _calling_enabled IS NULL OR _allow_video IS NULL OR _allow_group IS NULL OR _require_verified IS NULL
     OR _max_minutes IS NULL OR _max_minutes NOT BETWEEN 1 AND 60 OR _cooldown_minutes IS NULL OR _cooldown_minutes NOT BETWEEN 0 AND 1440
     OR _max_participants IS NULL OR _max_participants NOT BETWEEN 2 AND 8 OR _max_simultaneous_calls IS NULL OR _max_simultaneous_calls NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'Call length must be 1–60 minutes, cooldown 0–1440 minutes, people 2–8 and calls at once 1–500'; END IF;
  SELECT to_jsonb(s) INTO before FROM public.private_call_settings s WHERE id FOR UPDATE;
  UPDATE public.private_call_settings SET calling_enabled = _calling_enabled, allow_video = _allow_video, allow_group = _allow_group,
    require_verified = _require_verified, max_minutes = _max_minutes, cooldown_minutes = _cooldown_minutes, max_participants = _max_participants,
    max_simultaneous_calls = _max_simultaneous_calls, updated_at = now(), updated_by = auth.uid() WHERE id;
  SELECT to_jsonb(s) INTO after FROM public.private_call_settings s WHERE id;
  IF (before - 'updated_at' - 'updated_by') IS DISTINCT FROM (after - 'updated_at' - 'updated_by') THEN
    INSERT INTO public.private_call_settings_history(changed_by, before, after) VALUES (auth.uid(), before, after);
  END IF;
  RETURN after;
END $$;

CREATE OR REPLACE FUNCTION public.staff_restrict_private_calls(_user uuid, _hours integer, _reason text) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE me uuid := auth.uid(); rid bigint; r record;
BEGIN
  IF NOT (public.has_role(me, 'owner') OR public.has_role(me, 'admin')) THEN RAISE EXCEPTION 'Owner or Admin access required' USING ERRCODE = '42501'; END IF;
  IF _user IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = _user) OR length(trim(COALESCE(_reason, ''))) < 3
     OR (_hours IS NOT NULL AND _hours NOT BETWEEN 1 AND 8760) THEN RAISE EXCEPTION 'Choose a member, a reason and 1–8760 hours (or no end)'; END IF;
  IF public.has_role(_user, 'owner') THEN RAISE EXCEPTION 'The Owner cannot be restricted' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.private_call_restrictions(user_id, until, reason, created_by)
    VALUES (_user, CASE WHEN _hours IS NULL THEN NULL ELSE now() + make_interval(hours => _hours) END, left(trim(_reason), 500), me) RETURNING id INTO rid;
  -- A restricted member leaves any call they are in.
  FOR r IN SELECT p.call_id FROM public.private_call_participants p JOIN public.private_calls c ON c.id = p.call_id
      WHERE p.user_id = _user AND p.status IN ('ringing','joined') AND c.status <> 'ended' ORDER BY p.call_id LOOP
    PERFORM 1 FROM public.private_calls WHERE id = r.call_id FOR UPDATE;
    IF EXISTS (SELECT 1 FROM public.private_call_participants p JOIN public.private_calls c ON c.id = p.call_id
        WHERE p.call_id = r.call_id AND p.user_id = _user AND p.status = 'joined' AND c.connected_at IS NOT NULL) THEN
      PERFORM public._private_call_cool(_user, r.call_id, (SELECT cooldown_minutes FROM public.private_calls WHERE id = r.call_id));
    END IF;
    UPDATE public.private_call_participants SET status = CASE WHEN status = 'ringing' THEN 'declined' ELSE 'left' END, left_at = now(),
      session_id = NULL, audio_track = NULL, video_track = NULL WHERE call_id = r.call_id AND user_id = _user;
    PERFORM public._private_call_settle(r.call_id);
  END LOOP;
  RETURN rid;
END $$;

CREATE OR REPLACE FUNCTION public.staff_lift_private_call_restriction(_id bigint) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE me uuid := auth.uid();
BEGIN
  IF NOT (public.has_role(me, 'owner') OR public.has_role(me, 'admin')) THEN RAISE EXCEPTION 'Owner or Admin access required' USING ERRCODE = '42501'; END IF;
  UPDATE public.private_call_restrictions SET lifted_at = now(), lifted_by = me WHERE id = _id AND lifted_at IS NULL;
END $$;

CREATE OR REPLACE FUNCTION public.staff_review_private_call_report(_id bigint) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE me uuid := auth.uid();
BEGIN
  IF NOT (public.has_role(me, 'owner') OR public.has_role(me, 'admin')) THEN RAISE EXCEPTION 'Owner or Admin access required' USING ERRCODE = '42501'; END IF;
  UPDATE public.private_call_reports SET reviewed_at = now(), reviewed_by = me WHERE id = _id AND reviewed_at IS NULL;
END $$;

DO $grants$
DECLARE f text;
BEGIN
  FOR f IN SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.proname ~ '^(_?private_calls?_|owner_set_private_call_settings$|staff_(restrict_private_calls|lift_private_call_restriction|review_private_call_report)$)' LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
    IF f !~ '^(public\.)?_' AND f !~ 'private_call_immutable' THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f); END IF;
  END LOOP;
END $grants$;

-- Ringing and the people in a call reach each device live.
DO $live$
DECLARE t text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH t IN ARRAY ARRAY['private_calls','private_call_participants'] LOOP
      IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
      END IF;
    END LOOP;
  END IF;
END $live$;
