-- Group Messaging (Phase 2, requirement 8). New tables and reviewed steps only: no existing table, rule or
-- function is changed. Members' browsers may only READ what their membership allows; every change (create,
-- invite, join, leave, remove, roles, ownership, messages, pins, reactions) goes through the steps below,
-- which take the acting member from the verified session, never from the request.

CREATE TABLE public.chat_group_config (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  member_limit integer NOT NULL DEFAULT 50 CHECK (member_limit BETWEEN 2 AND 500),
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.chat_group_config DEFAULT VALUES;

CREATE TABLE public.chat_group_privacy (
  user_id uuid PRIMARY KEY,
  who_can_add text NOT NULL DEFAULT 'everyone' CHECK (who_can_add IN ('everyone', 'following', 'mutual', 'nobody')),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.chat_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 300),
  picture_path text CHECK (picture_path IS NULL OR char_length(picture_path) <= 300),
  owner_id uuid NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz
);

CREATE TABLE public.chat_group_members (
  group_id uuid NOT NULL REFERENCES public.chat_groups(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member')),
  status text NOT NULL DEFAULT 'invited' CHECK (status IN ('invited', 'active', 'declined', 'left', 'removed')),
  invited_by uuid,
  muted boolean NOT NULL DEFAULT false,
  archived boolean NOT NULL DEFAULT false,
  last_read_at timestamptz,
  joined_at timestamptz,
  status_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, user_id)
);
CREATE INDEX chat_group_members_user_idx ON public.chat_group_members (user_id, status);
-- One owner per group, always.
CREATE UNIQUE INDEX chat_group_members_one_owner ON public.chat_group_members (group_id) WHERE role = 'owner' AND status = 'active';

CREATE TABLE public.chat_group_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES public.chat_groups(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL,
  sender_username text NOT NULL,
  kind text NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'share', 'system')),
  content text NOT NULL CHECK (char_length(content) <= 2000),
  share jsonb,
  reply_to_id uuid REFERENCES public.chat_group_messages(id),
  mentions uuid[] NOT NULL DEFAULT '{}',
  pinned_at timestamptz,
  pinned_by uuid,
  edited_at timestamptz,
  deleted_at timestamptz,
  deleted_by uuid,
  -- Moves whenever a reaction is added or removed, so members' screens refresh through the message's own read rule.
  reactions_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chat_group_messages_group_idx ON public.chat_group_messages (group_id, created_at DESC);
CREATE INDEX chat_group_messages_sender_idx ON public.chat_group_messages (sender_id, created_at DESC);

CREATE TABLE public.chat_group_reactions (
  message_id uuid NOT NULL REFERENCES public.chat_group_messages(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  emoji text NOT NULL CHECK (char_length(emoji) BETWEEN 1 AND 16),
  group_id uuid NOT NULL REFERENCES public.chat_groups(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, user_id, emoji)
);
CREATE INDEX chat_group_reactions_group_idx ON public.chat_group_reactions (group_id);

-- What a message said before it was edited, unsent or removed. Kept for reports and disputes; no member can
-- read or change it from a browser.
CREATE TABLE public.chat_group_message_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL,
  group_id uuid NOT NULL,
  event text NOT NULL CHECK (event IN ('edited', 'unsent', 'removed', 'pinned', 'unpinned')),
  actor_id uuid NOT NULL,
  author_id uuid NOT NULL,
  prev_content text,
  prev_share jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chat_group_message_history_message_idx ON public.chat_group_message_history (message_id);

REVOKE ALL ON public.chat_group_config, public.chat_group_privacy, public.chat_groups, public.chat_group_members,
  public.chat_group_messages, public.chat_group_reactions, public.chat_group_message_history FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.chat_group_config, public.chat_groups, public.chat_group_members, public.chat_group_messages,
  public.chat_group_reactions TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.chat_group_privacy TO authenticated;
GRANT ALL ON public.chat_group_config, public.chat_group_privacy, public.chat_groups, public.chat_group_members,
  public.chat_group_messages, public.chat_group_reactions, public.chat_group_message_history TO service_role;

ALTER TABLE public.chat_group_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_group_privacy ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_group_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_group_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_group_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_group_message_history ENABLE ROW LEVEL SECURITY;

-- The signed-in member's own standing in a group (never anyone else's).
CREATE FUNCTION public.chat_group_my_status(_group uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT m.status FROM public.chat_group_members m WHERE m.group_id = _group AND m.user_id = auth.uid()
$$;

CREATE POLICY "Signed-in members read the group size setting" ON public.chat_group_config
  FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
CREATE POLICY "Members read their own group privacy choice" ON public.chat_group_privacy
  FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY "Members set their own group privacy choice" ON public.chat_group_privacy
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY "Members change their own group privacy choice" ON public.chat_group_privacy
  FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY "Members and invited members see their groups" ON public.chat_groups
  FOR SELECT TO authenticated USING (public.chat_group_my_status(id) IN ('active', 'invited'));
CREATE POLICY "Members see their own row and current members of their groups" ON public.chat_group_members
  FOR SELECT TO authenticated USING (
    user_id = auth.uid()
    OR (status IN ('active', 'invited') AND public.chat_group_my_status(group_id) = 'active'));
CREATE POLICY "Only current members read group messages" ON public.chat_group_messages
  FOR SELECT TO authenticated USING (public.chat_group_my_status(group_id) = 'active');
CREATE POLICY "Only current members read group reactions" ON public.chat_group_reactions
  FOR SELECT TO authenticated USING (public.chat_group_my_status(group_id) = 'active');

-- ---------------------------------------------------------------------------------------------------------
-- Internal helpers (never callable from a browser).

CREATE FUNCTION public._chat_group_actor() RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE _me uuid := auth.uid();
BEGIN
  IF _me IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  IF NOT public.security_actor_active() THEN
    RAISE EXCEPTION 'Your account cannot use group chats right now' USING ERRCODE = '42501';
  END IF;
  RETURN _me;
END $$;

-- Why _actor may not invite _target, or NULL. Blocks and privacy choices give the same answer on purpose, so
-- nobody can tell which of the two applies.
CREATE FUNCTION public._chat_group_invite_block(_actor uuid, _target uuid) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE _who text;
BEGIN
  IF _target IS NULL OR _target = _actor THEN RETURN 'self'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = _target) THEN RETURN 'unavailable'; END IF;
  IF public.comm_users_blocked(_actor, _target) THEN RETURN 'unavailable'; END IF;
  SELECT who_can_add INTO _who FROM public.chat_group_privacy WHERE user_id = _target;
  _who := coalesce(_who, 'everyone');
  IF _who = 'nobody' THEN RETURN 'unavailable'; END IF;
  IF _who IN ('following', 'mutual')
     AND NOT EXISTS (SELECT 1 FROM public.follows f WHERE f.follower_id = _target AND f.followee_id = _actor) THEN
    RETURN 'unavailable';
  END IF;
  IF _who = 'mutual'
     AND NOT EXISTS (SELECT 1 FROM public.follows f WHERE f.follower_id = _actor AND f.followee_id = _target) THEN
    RETURN 'unavailable';
  END IF;
  RETURN NULL;
END $$;

-- Adds one invitation. Callers hold the lock on the group row. Returns 'invited' or the reason it was not sent.
CREATE FUNCTION public._chat_group_invite(_group uuid, _group_name text, _actor uuid, _actor_name text, _target uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _why text; _cur public.chat_group_members%ROWTYPE; _limit integer; _n integer;
BEGIN
  _why := public._chat_group_invite_block(_actor, _target);
  IF _why IS NOT NULL THEN RETURN _why; END IF;
  SELECT member_limit INTO _limit FROM public.chat_group_config;
  SELECT count(*) INTO _n FROM public.chat_group_members WHERE group_id = _group AND status IN ('active', 'invited');
  SELECT * INTO _cur FROM public.chat_group_members WHERE group_id = _group AND user_id = _target FOR UPDATE;
  IF FOUND AND _cur.status = 'active' THEN RETURN 'already_member'; END IF;
  IF FOUND AND _cur.status = 'invited' THEN RETURN 'already_invited'; END IF;
  IF _n >= coalesce(_limit, 50) THEN RETURN 'group_full'; END IF;
  IF FOUND THEN
    -- Someone who said no or left is not asked again for a day.
    IF _cur.status IN ('declined', 'left') AND _cur.status_at > now() - interval '24 hours' THEN RETURN 'unavailable'; END IF;
    UPDATE public.chat_group_members SET status = 'invited', role = 'member', invited_by = _actor, status_at = now()
     WHERE group_id = _group AND user_id = _target;
  ELSE
    INSERT INTO public.chat_group_members (group_id, user_id, role, status, invited_by) VALUES (_group, _target, 'member', 'invited', _actor);
  END IF;
  BEGIN
    PERFORM public.notify_user(_user_id => _target, _type => 'message', _category => 'social',
      _body => '@' || _actor_name || ' invited you to the group "' || left(_group_name, 60) || '"', _link => '/messages?tab=groups');
  EXCEPTION WHEN OTHERS THEN NULL; -- a notice that cannot be sent never undoes the invitation
  END;
  RETURN 'invited';
END $$;

-- The acting member's role in an open group, with the group row locked. Refuses non-members.
CREATE FUNCTION public._chat_group_role(_group uuid, _me uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _closed timestamptz; _role text;
BEGIN
  SELECT closed_at INTO _closed FROM public.chat_groups WHERE id = _group FOR UPDATE;
  IF NOT FOUND OR _closed IS NOT NULL THEN RAISE EXCEPTION 'Group not found' USING ERRCODE = '42501'; END IF;
  SELECT role INTO _role FROM public.chat_group_members WHERE group_id = _group AND user_id = _me AND status = 'active';
  IF _role IS NULL THEN RAISE EXCEPTION 'Only members of this group can do that' USING ERRCODE = '42501'; END IF;
  RETURN _role;
END $$;

CREATE FUNCTION public._chat_group_note(_group uuid, _me uuid, _text text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.chat_group_messages (group_id, sender_id, sender_username, kind, content)
  SELECT _group, _me, coalesce(p.username, 'member'), 'system', _text FROM public.profiles p WHERE p.id = _me;
  UPDATE public.chat_groups SET updated_at = now() WHERE id = _group;
$$;

-- ---------------------------------------------------------------------------------------------------------
-- Steps members call.

CREATE FUNCTION public.create_chat_group(_name text, _description text, _member_ids uuid[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _me uuid := public._chat_group_actor(); _uname text; _gid uuid; _id uuid; _res text;
  _invited integer := 0; _skipped jsonb := '[]'::jsonb; _nm text := btrim(coalesce(_name, '')); _ds text := btrim(coalesce(_description, ''));
BEGIN
  IF char_length(_nm) < 1 OR char_length(_nm) > 60 THEN RAISE EXCEPTION 'A group name has 1 to 60 characters' USING ERRCODE = '22023'; END IF;
  IF char_length(_ds) > 300 THEN RAISE EXCEPTION 'A group description has up to 300 characters' USING ERRCODE = '22023'; END IF;
  SELECT username INTO _uname FROM public.profiles WHERE id = _me;
  IF _uname IS NULL THEN RAISE EXCEPTION 'Finish setting up your profile first' USING ERRCODE = '42501'; END IF;
  IF (SELECT count(*) FROM public.chat_groups WHERE created_by = _me AND created_at > now() - interval '24 hours') >= 10 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'too_many_groups');
  END IF;
  INSERT INTO public.chat_groups (name, description, owner_id, created_by) VALUES (_nm, _ds, _me, _me) RETURNING id INTO _gid;
  INSERT INTO public.chat_group_members (group_id, user_id, role, status, joined_at, last_read_at) VALUES (_gid, _me, 'owner', 'active', now(), now());
  PERFORM public._chat_group_note(_gid, _me, 'created the group');
  FOR _id IN SELECT DISTINCT u FROM unnest((coalesce(_member_ids, '{}'::uuid[]))[1:100]) AS u WHERE u IS NOT NULL LOOP
    _res := public._chat_group_invite(_gid, _nm, _me, _uname, _id);
    IF _res = 'invited' THEN _invited := _invited + 1;
    ELSE _skipped := _skipped || jsonb_build_object('user_id', _id, 'reason', _res); END IF;
  END LOOP;
  RETURN jsonb_build_object('ok', true, 'group_id', _gid, 'invited', _invited, 'skipped', _skipped);
END $$;

CREATE FUNCTION public.invite_to_chat_group(_group_id uuid, _user_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _me uuid := public._chat_group_actor(); _role text := public._chat_group_role(_group_id, _me); _uname text; _gname text; _res text;
BEGIN
  IF _role NOT IN ('owner', 'admin') THEN
    RAISE EXCEPTION 'Only the group owner or an administrator can invite members' USING ERRCODE = '42501';
  END IF;
  IF (SELECT count(*) FROM public.chat_group_members WHERE invited_by = _me AND status = 'invited' AND status_at > now() - interval '1 hour') >= 60 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'slow_down');
  END IF;
  SELECT username INTO _uname FROM public.profiles WHERE id = _me;
  SELECT name INTO _gname FROM public.chat_groups WHERE id = _group_id;
  _res := public._chat_group_invite(_group_id, _gname, _me, coalesce(_uname, 'member'), _user_id);
  RETURN jsonb_build_object('ok', _res = 'invited', 'reason', _res);
END $$;

CREATE FUNCTION public.answer_chat_group_invite(_group_id uuid, _accept boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _me uuid := public._chat_group_actor(); _closed timestamptz;
BEGIN
  SELECT closed_at INTO _closed FROM public.chat_groups WHERE id = _group_id FOR UPDATE;
  IF NOT FOUND OR _closed IS NOT NULL THEN RAISE EXCEPTION 'Group not found' USING ERRCODE = '42501'; END IF;
  UPDATE public.chat_group_members
     SET status = CASE WHEN _accept THEN 'active' ELSE 'declined' END, status_at = now(),
         joined_at = CASE WHEN _accept THEN now() ELSE joined_at END, last_read_at = now()
   WHERE group_id = _group_id AND user_id = _me AND status = 'invited';
  IF NOT FOUND THEN RAISE EXCEPTION 'There is no invitation to answer' USING ERRCODE = '42501'; END IF;
  IF _accept THEN PERFORM public._chat_group_note(_group_id, _me, 'joined the group'); END IF;
  RETURN jsonb_build_object('ok', true, 'joined', coalesce(_accept, false));
END $$;

CREATE FUNCTION public.leave_chat_group(_group_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _me uuid := public._chat_group_actor(); _role text := public._chat_group_role(_group_id, _me); _closed boolean := false;
BEGIN
  IF _role = 'owner' THEN
    IF EXISTS (SELECT 1 FROM public.chat_group_members WHERE group_id = _group_id AND status = 'active' AND user_id <> _me) THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'transfer_first');
    END IF;
    -- The last person leaving closes the group; its messages are kept, and open invitations are withdrawn.
    UPDATE public.chat_groups SET closed_at = now(), updated_at = now() WHERE id = _group_id;
    UPDATE public.chat_group_members SET status = 'removed', status_at = now() WHERE group_id = _group_id AND status = 'invited';
    _closed := true;
  ELSE
    PERFORM public._chat_group_note(_group_id, _me, 'left the group');
  END IF;
  UPDATE public.chat_group_members SET status = 'left', role = 'member', status_at = now() WHERE group_id = _group_id AND user_id = _me;
  RETURN jsonb_build_object('ok', true, 'closed', _closed);
END $$;

CREATE FUNCTION public.remove_chat_group_member(_group_id uuid, _user_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _me uuid := public._chat_group_actor(); _role text := public._chat_group_role(_group_id, _me); _t public.chat_group_members%ROWTYPE; _name text;
BEGIN
  IF _role NOT IN ('owner', 'admin') THEN
    RAISE EXCEPTION 'Only the group owner or an administrator can remove members' USING ERRCODE = '42501';
  END IF;
  IF _user_id = _me THEN RAISE EXCEPTION 'Use Leave group to leave' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _t FROM public.chat_group_members WHERE group_id = _group_id AND user_id = _user_id AND status IN ('active', 'invited') FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_member'); END IF;
  IF _t.role = 'owner' THEN RAISE EXCEPTION 'The group owner cannot be removed' USING ERRCODE = '42501'; END IF;
  IF _role = 'admin' AND _t.role <> 'member' THEN
    RAISE EXCEPTION 'Administrators can remove members only' USING ERRCODE = '42501';
  END IF;
  UPDATE public.chat_group_members SET status = 'removed', role = 'member', status_at = now() WHERE group_id = _group_id AND user_id = _user_id;
  IF _t.status = 'active' THEN
    SELECT username INTO _name FROM public.profiles WHERE id = _user_id;
    PERFORM public._chat_group_note(_group_id, _me, 'removed @' || coalesce(_name, 'member'));
  END IF;
  RETURN jsonb_build_object('ok', true);
END $$;

CREATE FUNCTION public.set_chat_group_role(_group_id uuid, _user_id uuid, _role text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _me uuid := public._chat_group_actor(); _mine text := public._chat_group_role(_group_id, _me); _name text;
BEGIN
  IF _mine <> 'owner' THEN RAISE EXCEPTION 'Only the group owner can change administrators' USING ERRCODE = '42501'; END IF;
  IF _role NOT IN ('admin', 'member') OR _user_id = _me THEN RAISE EXCEPTION 'Choose administrator or member for another member' USING ERRCODE = '22023'; END IF;
  UPDATE public.chat_group_members SET role = _role WHERE group_id = _group_id AND user_id = _user_id AND status = 'active' AND role <> 'owner';
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_member'); END IF;
  SELECT username INTO _name FROM public.profiles WHERE id = _user_id;
  PERFORM public._chat_group_note(_group_id, _me, CASE WHEN _role = 'admin' THEN 'made @' || coalesce(_name, 'member') || ' an administrator'
    ELSE 'removed @' || coalesce(_name, 'member') || ' as administrator' END);
  RETURN jsonb_build_object('ok', true);
END $$;

CREATE FUNCTION public.transfer_chat_group_ownership(_group_id uuid, _user_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _me uuid := public._chat_group_actor(); _mine text := public._chat_group_role(_group_id, _me); _name text;
BEGIN
  IF _mine <> 'owner' THEN RAISE EXCEPTION 'Only the group owner can transfer ownership' USING ERRCODE = '42501'; END IF;
  IF _user_id = _me OR NOT EXISTS (SELECT 1 FROM public.chat_group_members WHERE group_id = _group_id AND user_id = _user_id AND status = 'active') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_member');
  END IF;
  UPDATE public.chat_group_members SET role = 'admin' WHERE group_id = _group_id AND user_id = _me;
  UPDATE public.chat_group_members SET role = 'owner' WHERE group_id = _group_id AND user_id = _user_id;
  UPDATE public.chat_groups SET owner_id = _user_id, updated_at = now() WHERE id = _group_id;
  SELECT username INTO _name FROM public.profiles WHERE id = _user_id;
  PERFORM public._chat_group_note(_group_id, _me, 'made @' || coalesce(_name, 'member') || ' the group owner');
  RETURN jsonb_build_object('ok', true);
END $$;

CREATE FUNCTION public.update_chat_group(_group_id uuid, _name text, _description text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _me uuid := public._chat_group_actor(); _role text := public._chat_group_role(_group_id, _me);
  _nm text := btrim(coalesce(_name, '')); _ds text := btrim(coalesce(_description, ''));
BEGIN
  IF _role NOT IN ('owner', 'admin') THEN
    RAISE EXCEPTION 'Only the group owner or an administrator can edit the group' USING ERRCODE = '42501';
  END IF;
  IF char_length(_nm) < 1 OR char_length(_nm) > 60 THEN RAISE EXCEPTION 'A group name has 1 to 60 characters' USING ERRCODE = '22023'; END IF;
  IF char_length(_ds) > 300 THEN RAISE EXCEPTION 'A group description has up to 300 characters' USING ERRCODE = '22023'; END IF;
  UPDATE public.chat_groups SET name = _nm, description = _ds WHERE id = _group_id AND (name, description) IS DISTINCT FROM (_nm, _ds);
  IF FOUND THEN PERFORM public._chat_group_note(_group_id, _me, 'updated the group details'); END IF;
  RETURN jsonb_build_object('ok', true);
END $$;

CREATE FUNCTION public.send_chat_group_message(_group_id uuid, _content text, _reply_to_id uuid DEFAULT NULL, _share jsonb DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _me uuid := public._chat_group_actor(); _role text := public._chat_group_role(_group_id, _me); _txt text := btrim(coalesce(_content, ''));
  _uname text; _gname text; _id uuid; _clean jsonb; _mentions uuid[]; _m uuid;
BEGIN
  IF char_length(_txt) < 1 OR char_length(_txt) > 2000 THEN RAISE EXCEPTION 'A message has 1 to 2000 characters' USING ERRCODE = '22023'; END IF;
  IF (SELECT count(*) FROM public.chat_group_messages WHERE sender_id = _me AND kind <> 'system' AND created_at > now() - interval '30 seconds') >= 20 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'slow_down');
  END IF;
  IF _reply_to_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.chat_group_messages WHERE id = _reply_to_id AND group_id = _group_id AND kind <> 'system') THEN
    RAISE EXCEPTION 'That message is not in this group' USING ERRCODE = '22023';
  END IF;
  IF _share IS NOT NULL THEN
    IF jsonb_typeof(_share) <> 'object' OR coalesce(_share ->> 'type', '') NOT IN ('listing', 'hub', 'bazaar', 'vault', 'post', 'reel', 'show', 'profile')
       OR coalesce(_share ->> 'id', '') !~ '^[A-Za-z0-9_.@-]{1,64}$' THEN
      RAISE EXCEPTION 'That item cannot be shared here' USING ERRCODE = '22023';
    END IF;
    _clean := jsonb_build_object('type', _share ->> 'type', 'id', _share ->> 'id');
  END IF;
  SELECT username INTO _uname FROM public.profiles WHERE id = _me;
  SELECT coalesce(array_agg(x.id), '{}') INTO _mentions FROM (
    SELECT DISTINCT p.id FROM regexp_matches(_txt, '@([A-Za-z0-9_.]{2,30})', 'g') AS hit(parts)
      JOIN public.profiles p ON lower(p.username) = lower(hit.parts[1])
      JOIN public.chat_group_members gm ON gm.user_id = p.id AND gm.group_id = _group_id AND gm.status = 'active'
     WHERE p.id <> _me LIMIT 20) x;
  INSERT INTO public.chat_group_messages (group_id, sender_id, sender_username, kind, content, share, reply_to_id, mentions)
  VALUES (_group_id, _me, coalesce(_uname, 'member'), CASE WHEN _clean IS NULL THEN 'text' ELSE 'share' END, _txt, _clean, _reply_to_id, _mentions)
  RETURNING id INTO _id;
  UPDATE public.chat_groups SET updated_at = now() WHERE id = _group_id RETURNING name INTO _gname;
  UPDATE public.chat_group_members SET last_read_at = now() WHERE group_id = _group_id AND user_id = _me;
  FOREACH _m IN ARRAY _mentions LOOP
    IF EXISTS (SELECT 1 FROM public.chat_group_members WHERE group_id = _group_id AND user_id = _m AND NOT muted) THEN
      BEGIN
        PERFORM public.notify_user(_user_id => _m, _type => 'mention', _category => 'social',
          _body => '@' || coalesce(_uname, 'member') || ' mentioned you in "' || left(_gname, 60) || '"', _link => '/messages/group/' || _group_id::text);
      EXCEPTION WHEN OTHERS THEN NULL;
      END;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('ok', true, 'id', _id);
END $$;

CREATE FUNCTION public.edit_chat_group_message(_message_id uuid, _content text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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
END $$;

CREATE FUNCTION public.delete_chat_group_message(_message_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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
END $$;

CREATE FUNCTION public.pin_chat_group_message(_message_id uuid, _pin boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _me uuid := public._chat_group_actor(); _msg public.chat_group_messages%ROWTYPE; _role text;
BEGIN
  SELECT * INTO _msg FROM public.chat_group_messages WHERE id = _message_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Message not found' USING ERRCODE = '42501'; END IF;
  _role := public._chat_group_role(_msg.group_id, _me);
  IF _role NOT IN ('owner', 'admin') THEN
    RAISE EXCEPTION 'Only the group owner or an administrator can pin messages' USING ERRCODE = '42501';
  END IF;
  IF _msg.kind = 'system' OR _msg.deleted_at IS NOT NULL THEN RAISE EXCEPTION 'That message cannot be pinned' USING ERRCODE = '22023'; END IF;
  IF coalesce(_pin, false) = (_msg.pinned_at IS NOT NULL) THEN RETURN jsonb_build_object('ok', true); END IF;
  IF _pin AND (SELECT count(*) FROM public.chat_group_messages WHERE group_id = _msg.group_id AND pinned_at IS NOT NULL) >= 20 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'too_many_pins');
  END IF;
  UPDATE public.chat_group_messages SET pinned_at = CASE WHEN _pin THEN now() END, pinned_by = CASE WHEN _pin THEN _me END WHERE id = _msg.id;
  INSERT INTO public.chat_group_message_history (message_id, group_id, event, actor_id, author_id)
  VALUES (_msg.id, _msg.group_id, CASE WHEN _pin THEN 'pinned' ELSE 'unpinned' END, _me, _msg.sender_id);
  RETURN jsonb_build_object('ok', true);
END $$;

CREATE FUNCTION public.react_chat_group_message(_message_id uuid, _emoji text, _on boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _me uuid := public._chat_group_actor(); _msg public.chat_group_messages%ROWTYPE; _role text;
BEGIN
  SELECT * INTO _msg FROM public.chat_group_messages WHERE id = _message_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Message not found' USING ERRCODE = '42501'; END IF;
  _role := public._chat_group_role(_msg.group_id, _me);
  IF _msg.kind = 'system' OR _msg.deleted_at IS NOT NULL THEN RAISE EXCEPTION 'That message cannot be reacted to' USING ERRCODE = '22023'; END IF;
  IF _emoji IS NULL OR char_length(_emoji) < 1 OR char_length(_emoji) > 16 THEN RAISE EXCEPTION 'Choose one emoji' USING ERRCODE = '22023'; END IF;
  IF coalesce(_on, false) THEN
    IF (SELECT count(*) FROM public.chat_group_reactions WHERE message_id = _msg.id AND user_id = _me) >= 6 THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'too_many_reactions');
    END IF;
    INSERT INTO public.chat_group_reactions (message_id, user_id, emoji, group_id) VALUES (_msg.id, _me, _emoji, _msg.group_id) ON CONFLICT DO NOTHING;
  ELSE
    DELETE FROM public.chat_group_reactions WHERE message_id = _msg.id AND user_id = _me AND emoji = _emoji;
  END IF;
  UPDATE public.chat_group_messages SET reactions_at = now() WHERE id = _msg.id;
  RETURN jsonb_build_object('ok', true);
END $$;

CREATE FUNCTION public.set_chat_group_prefs(_group_id uuid, _muted boolean, _archived boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _me uuid := public._chat_group_actor();
BEGIN
  UPDATE public.chat_group_members SET muted = coalesce(_muted, muted), archived = coalesce(_archived, archived)
   WHERE group_id = _group_id AND user_id = _me AND status = 'active';
  IF NOT FOUND THEN RAISE EXCEPTION 'Only members of this group can do that' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object('ok', true);
END $$;

CREATE FUNCTION public.mark_chat_group_read(_group_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _me uuid := public._chat_group_actor();
BEGIN
  UPDATE public.chat_group_members SET last_read_at = now() WHERE group_id = _group_id AND user_id = _me AND status = 'active';
  RETURN jsonb_build_object('ok', FOUND);
END $$;

-- The platform Owner alone sets how many members a group may have. Lowering it never removes anyone.
CREATE FUNCTION public.set_chat_group_member_limit(_limit integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _me uuid := public._chat_group_actor();
BEGIN
  IF NOT public.has_role(_me, 'owner'::public.app_role) THEN
    RAISE EXCEPTION 'Only the platform Owner can change the group size limit' USING ERRCODE = '42501';
  END IF;
  IF _limit IS NULL OR _limit < 2 OR _limit > 500 THEN RAISE EXCEPTION 'The limit is between 2 and 500 members' USING ERRCODE = '22023'; END IF;
  UPDATE public.chat_group_config SET member_limit = _limit, updated_by = _me, updated_at = now();
  RETURN jsonb_build_object('ok', true, 'member_limit', _limit);
END $$;

-- The signed-in member's groups and invitations, newest activity first. An invitation shows the group's
-- name only: never its messages.
CREATE FUNCTION public.chat_group_inbox() RETURNS TABLE (
  group_id uuid, name text, description text, role text, status text, muted boolean, archived boolean, invited_by uuid,
  member_count integer, last_message_at timestamptz, last_message text, last_sender text, unread integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT g.id, g.name, g.description, m.role, m.status, m.muted, m.archived, m.invited_by,
    (SELECT count(*)::integer FROM public.chat_group_members x WHERE x.group_id = g.id AND x.status = 'active'),
    CASE WHEN m.status = 'active' THEN lm.created_at END,
    CASE WHEN m.status = 'active' THEN CASE WHEN lm.deleted_at IS NOT NULL THEN '' ELSE left(lm.content, 140) END END,
    CASE WHEN m.status = 'active' THEN lm.sender_username END,
    CASE WHEN m.status = 'active' THEN (SELECT count(*)::integer FROM public.chat_group_messages y
      WHERE y.group_id = g.id AND y.sender_id <> m.user_id AND y.kind <> 'system' AND y.deleted_at IS NULL
        AND y.created_at > coalesce(m.last_read_at, m.joined_at, m.created_at)) ELSE 0 END
  FROM public.chat_group_members m
  JOIN public.chat_groups g ON g.id = m.group_id AND g.closed_at IS NULL
  LEFT JOIN LATERAL (SELECT z.created_at, z.content, z.sender_username, z.deleted_at FROM public.chat_group_messages z
                     WHERE z.group_id = g.id ORDER BY z.created_at DESC LIMIT 1) lm ON true
  WHERE m.user_id = auth.uid() AND m.status IN ('active', 'invited')
  ORDER BY coalesce(lm.created_at, g.created_at) DESC
  LIMIT 200
$$;

REVOKE ALL ON FUNCTION public._chat_group_actor(), public._chat_group_invite_block(uuid, uuid),
  public._chat_group_invite(uuid, text, uuid, text, uuid), public._chat_group_role(uuid, uuid),
  public._chat_group_note(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chat_group_my_status(uuid), public.create_chat_group(text, text, uuid[]),
  public.invite_to_chat_group(uuid, uuid), public.answer_chat_group_invite(uuid, boolean), public.leave_chat_group(uuid),
  public.remove_chat_group_member(uuid, uuid), public.set_chat_group_role(uuid, uuid, text),
  public.transfer_chat_group_ownership(uuid, uuid), public.update_chat_group(uuid, text, text),
  public.send_chat_group_message(uuid, text, uuid, jsonb), public.edit_chat_group_message(uuid, text),
  public.delete_chat_group_message(uuid), public.pin_chat_group_message(uuid, boolean),
  public.react_chat_group_message(uuid, text, boolean), public.set_chat_group_prefs(uuid, boolean, boolean),
  public.mark_chat_group_read(uuid), public.set_chat_group_member_limit(integer), public.chat_group_inbox() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_group_my_status(uuid), public.create_chat_group(text, text, uuid[]),
  public.invite_to_chat_group(uuid, uuid), public.answer_chat_group_invite(uuid, boolean), public.leave_chat_group(uuid),
  public.remove_chat_group_member(uuid, uuid), public.set_chat_group_role(uuid, uuid, text),
  public.transfer_chat_group_ownership(uuid, uuid), public.update_chat_group(uuid, text, text),
  public.send_chat_group_message(uuid, text, uuid, jsonb), public.edit_chat_group_message(uuid, text),
  public.delete_chat_group_message(uuid), public.pin_chat_group_message(uuid, boolean),
  public.react_chat_group_message(uuid, text, boolean), public.set_chat_group_prefs(uuid, boolean, boolean),
  public.mark_chat_group_read(uuid), public.set_chat_group_member_limit(integer), public.chat_group_inbox() TO authenticated, service_role;

-- Live updates: members receive only rows their read rules above allow. Rows in these two tables are never
-- deleted (messages are emptied, memberships change status), so no change reaches anyone outside the group.
-- Reactions are not published: adding or removing one moves reactions_at on its message instead.
ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_group_messages, public.chat_group_members;
