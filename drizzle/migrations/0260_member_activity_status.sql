-- Member activity status (Owner requirement 18, approved Dec 18 2026 for development and isolated testing).
-- NOT applied to the live database. Adds two record tables browsers cannot read, replaces touch_presence and
-- dm_presence (same names and answers, so the released app keeps working), and adds the steps below.
-- Undo: recovery.sql (restores the two replaced steps exactly, closes the new entry points, keeps every row).

-- One row per member: the chosen audience (NULL = not chosen, the default depends on the profile) and the private
-- name of the member's live-update channel. Browsers cannot read or write it, so the channel name cannot be copied.
CREATE TABLE public.member_activity_settings (
  user_id uuid PRIMARY KEY,
  visibility text CHECK (visibility IN ('everyone','followers','mutual','nobody')),
  topic_key text NOT NULL UNIQUE DEFAULT replace(gen_random_uuid()::text, '-', ''),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- One row per signed-in device (the sign-in session inside the verified token, never a value the browser sends).
CREATE TABLE public.member_activity_sessions (
  user_id uuid NOT NULL,
  session_id text NOT NULL,
  last_beat_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, session_id)
);
REVOKE ALL ON public.member_activity_settings, public.member_activity_sessions FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.member_activity_settings, public.member_activity_sessions TO service_role;
ALTER TABLE public.member_activity_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_activity_sessions ENABLE ROW LEVEL SECURITY;

-- The audience in force. An earlier "Show when I'm online" switched off always means Nobody. Without a choice:
-- Everyone for a public profile, followers for a private one.
CREATE FUNCTION public.member_activity_rule(_user uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT CASE
    WHEN (SELECT p.show_presence FROM public.user_messaging_prefs p WHERE p.user_id = _user) = false THEN 'nobody'
    ELSE COALESCE(
      (SELECT s.visibility FROM public.member_activity_settings s WHERE s.user_id = _user),
      CASE WHEN EXISTS (SELECT 1 FROM public.personal_social_identities i WHERE i.user_id = _user AND i.audience <> 'public')
           THEN 'followers' ELSE 'everyone' END)
  END;
$$;

-- The one decision every read and every live-update channel uses.
CREATE FUNCTION public.member_activity_visible(_viewer uuid, _target uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT _viewer IS NOT NULL AND _target IS NOT NULL
    AND NOT public.account_is_deactivated(_target)
    AND CASE
      WHEN _viewer = _target THEN public.member_activity_rule(_target) <> 'nobody'
      WHEN public.comm_users_blocked(_viewer, _target) THEN false
      ELSE CASE public.member_activity_rule(_target)
        WHEN 'everyone' THEN true
        WHEN 'followers' THEN EXISTS (SELECT 1 FROM public.follows f WHERE f.follower_id = _viewer AND f.followee_id = _target)
        WHEN 'mutual' THEN EXISTS (SELECT 1 FROM public.follows f WHERE f.follower_id = _viewer AND f.followee_id = _target)
                       AND EXISTS (SELECT 1 FROM public.follows f WHERE f.follower_id = _target AND f.followee_id = _viewer)
        ELSE false END
    END;
$$;

-- Internal: tell everyone listening to a member that something changed. Never fails the caller.
CREATE FUNCTION public.member_activity_ring(_user uuid, _event text, _payload jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _key text;
BEGIN
  SELECT s.topic_key INTO _key FROM public.member_activity_settings s WHERE s.user_id = _user;
  IF _key IS NULL THEN RETURN; END IF;
  PERFORM realtime.send(_payload, _event, 'activity:' || _key, true);
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

-- Internal: give a member a new channel name, after telling the old listeners to ask again. Whoever is no longer
-- allowed cannot learn the new name.
CREATE FUNCTION public.member_activity_rotate(_user uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  PERFORM public.member_activity_ring(_user, 'refresh', '{}'::jsonb);
  UPDATE public.member_activity_settings SET topic_key = replace(gen_random_uuid()::text, '-', ''), updated_at = now() WHERE user_id = _user;
END $$;

-- Replaces the existing step (same name, same answer): also records this device and tells listeners.
CREATE OR REPLACE FUNCTION public.touch_presence() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _uid uuid := auth.uid(); _sid text; _prev timestamptz;
BEGIN
  IF _uid IS NULL THEN RETURN; END IF;
  INSERT INTO public.user_messaging_prefs (user_id, last_active_at) VALUES (_uid, now())
  ON CONFLICT (user_id) DO UPDATE SET last_active_at = now()
   WHERE public.user_messaging_prefs.last_active_at IS NULL OR public.user_messaging_prefs.last_active_at < now() - interval '45 seconds';
  BEGIN
    _sid := left(COALESCE(NULLIF(auth.jwt() ->> 'session_id', ''), 'default'), 64);
    SELECT max(a.last_beat_at) INTO _prev FROM public.member_activity_sessions a WHERE a.user_id = _uid;
    INSERT INTO public.member_activity_sessions AS a (user_id, session_id, last_beat_at) VALUES (_uid, _sid, now())
    ON CONFLICT (user_id, session_id) DO UPDATE SET last_beat_at = now() WHERE a.last_beat_at < now() - interval '45 seconds';
    IF NOT FOUND THEN RETURN; END IF;
    DELETE FROM public.member_activity_sessions a WHERE a.user_id = _uid AND a.last_beat_at < now() - interval '1 day';
    INSERT INTO public.member_activity_settings (user_id) VALUES (_uid) ON CONFLICT (user_id) DO NOTHING;
    IF (_prev IS NULL OR _prev < now() - interval '45 seconds') AND public.member_activity_rule(_uid) <> 'nobody' THEN
      PERFORM public.member_activity_ring(_uid, 'beat', jsonb_build_object('at', now()));
    END IF;
  EXCEPTION WHEN OTHERS THEN NULL;  -- the activity record must never break a page
  END;
END $$;

-- Signing out on this device. The member goes offline only when no other device is still active.
CREATE FUNCTION public.activity_sign_out() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _uid uuid := auth.uid(); _sid text;
BEGIN
  IF _uid IS NULL THEN RETURN; END IF;
  _sid := left(COALESCE(NULLIF(auth.jwt() ->> 'session_id', ''), 'default'), 64);
  DELETE FROM public.member_activity_sessions a WHERE a.user_id = _uid AND a.session_id = _sid;
  IF NOT EXISTS (SELECT 1 FROM public.member_activity_sessions a WHERE a.user_id = _uid AND a.last_beat_at > now() - interval '150 seconds') THEN
    PERFORM public.member_activity_ring(_uid, 'out', '{}'::jsonb);
  END IF;
END $$;

-- What the signed-in member may know about the listed members. A member who is hidden from the caller has no row
-- at all, so "hidden" can never be read as "offline".
CREATE FUNCTION public.member_activity(_ids uuid[]) RETURNS TABLE (member_id uuid, beat_at timestamptz, seen_at timestamptz, topic text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT u.id,
    (SELECT max(a.last_beat_at) FROM public.member_activity_sessions a WHERE a.user_id = u.id),
    (SELECT p.last_active_at FROM public.user_messaging_prefs p WHERE p.user_id = u.id),
    (SELECT 'activity:' || s.topic_key FROM public.member_activity_settings s WHERE s.user_id = u.id)
  FROM (SELECT DISTINCT x AS id FROM unnest(_ids[1:200]) AS x) u
  WHERE auth.uid() IS NOT NULL
    AND EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.id = u.id)
    AND public.member_activity_visible(auth.uid(), u.id);
$$;

-- Replaces the existing step (same name, same columns) so the earlier Messages request follows the same rule.
CREATE OR REPLACE FUNCTION public.dm_presence(_ids uuid[]) RETURNS TABLE (user_id uuid, online boolean, last_active_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT m.member_id, COALESCE(m.beat_at > now() - interval '150 seconds', false), COALESCE(m.beat_at, m.seen_at)
  FROM public.member_activity(_ids[1:100]) m
  WHERE COALESCE(m.beat_at, m.seen_at) IS NOT NULL;
$$;

CREATE FUNCTION public.my_activity_visibility() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT CASE WHEN auth.uid() IS NULL THEN NULL ELSE jsonb_build_object(
    'value', public.member_activity_rule(auth.uid()),
    'chosen', EXISTS (SELECT 1 FROM public.member_activity_settings s WHERE s.user_id = auth.uid() AND s.visibility IS NOT NULL)
             OR COALESCE((SELECT NOT p.show_presence FROM public.user_messaging_prefs p WHERE p.user_id = auth.uid()), false)) END;
$$;

CREATE FUNCTION public.set_activity_visibility(_value text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _uid uuid := auth.uid();
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Sign in to change this setting.'; END IF;
  IF _value IS NULL OR _value NOT IN ('everyone','followers','mutual','nobody') THEN RAISE EXCEPTION 'Choose Everyone, Approved Followers, Mutual Followers or Nobody.'; END IF;
  INSERT INTO public.member_activity_settings (user_id) VALUES (_uid) ON CONFLICT (user_id) DO NOTHING;
  PERFORM public.member_activity_rotate(_uid);   -- old listeners are told to ask again, under the new rule
  UPDATE public.member_activity_settings SET visibility = _value, updated_at = now() WHERE user_id = _uid;
  INSERT INTO public.user_messaging_prefs (user_id, show_presence) VALUES (_uid, _value <> 'nobody')
  ON CONFLICT (user_id) DO UPDATE SET show_presence = (_value <> 'nobody'), updated_at = now();
  RETURN _value;
END $$;

-- Live-update channels: a member may listen only to a channel whose owner's activity they may see right now.
CREATE FUNCTION public.member_activity_topic_allowed(_topic text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.member_activity_settings s
    WHERE 'activity:' || s.topic_key = _topic AND public.member_activity_visible(auth.uid(), s.user_id));
$$;
CREATE POLICY "Members hear only activity they may see" ON realtime.messages FOR SELECT TO authenticated
  USING (realtime.topic() LIKE 'activity:%' AND (SELECT public.member_activity_topic_allowed(realtime.topic())));

-- A block, an unfollow, a profile turned private or a deactivation can end someone's permission: the members get
-- new channel names. Never blocks the action.
CREATE FUNCTION public.member_activity_relation_changed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  BEGIN
    IF TG_TABLE_NAME = 'user_blocks' THEN
      PERFORM public.member_activity_rotate(NEW.blocker_id); PERFORM public.member_activity_rotate(NEW.blocked_id);
    ELSIF TG_TABLE_NAME IN ('personal_social_identities', 'account_deactivations') THEN
      PERFORM public.member_activity_rotate(NEW.user_id);
    ELSE
      PERFORM public.member_activity_rotate(OLD.followee_id); PERFORM public.member_activity_rotate(OLD.follower_id);
    END IF;
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
  RETURN NULL;
END $$;
CREATE TRIGGER zz_member_activity_block AFTER INSERT ON public.user_blocks FOR EACH ROW EXECUTE FUNCTION public.member_activity_relation_changed();
CREATE TRIGGER zz_member_activity_unfollow AFTER DELETE ON public.follows FOR EACH ROW EXECUTE FUNCTION public.member_activity_relation_changed();
-- A profile turned private (the default audience narrows) or a deactivated account also ends earlier permissions.
CREATE TRIGGER zz_member_activity_profile AFTER INSERT OR UPDATE OF audience ON public.personal_social_identities FOR EACH ROW EXECUTE FUNCTION public.member_activity_relation_changed();
CREATE TRIGGER zz_member_activity_deactivated AFTER INSERT ON public.account_deactivations FOR EACH ROW EXECUTE FUNCTION public.member_activity_relation_changed();

-- Public LIVE badge, separate from the activity setting: who is broadcasting a public show right now.
CREATE FUNCTION public.member_live_now(_ids uuid[]) RETURNS TABLE (host_id uuid, show_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT DISTINCT ON (l.seller_id) l.seller_id, l.id
  FROM public.live_streams l
  WHERE l.status = 'live' AND NOT COALESCE(l.is_private, false) AND l.seller_id = ANY (_ids[1:200])
    AND (auth.uid() IS NULL OR NOT public.comm_users_blocked(auth.uid(), l.seller_id))
  ORDER BY l.seller_id, l.id;
$$;
-- A public show starting or ending rings one shared, data-light channel. Runs last and can never block a show.
CREATE FUNCTION public.member_live_now_ring() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  BEGIN
    IF NOT COALESCE(NEW.is_private, false) AND (
         (TG_OP = 'INSERT' AND NEW.status = 'live')
      OR (TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM NEW.status AND 'live' IN (OLD.status, NEW.status))) THEN
      PERFORM realtime.send(jsonb_build_object('host', NEW.seller_id), 'changed', 'live-now', false);
    END IF;
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
  RETURN NULL;
END $$;
CREATE TRIGGER zz_member_live_now_ring AFTER INSERT OR UPDATE OF status ON public.live_streams FOR EACH ROW EXECUTE FUNCTION public.member_live_now_ring();

REVOKE ALL ON FUNCTION public.member_activity_rule(uuid), public.member_activity_visible(uuid, uuid), public.member_activity_ring(uuid, text, jsonb),
  public.member_activity_rotate(uuid), public.member_activity_relation_changed(), public.member_live_now_ring(),
  public.activity_sign_out(), public.member_activity(uuid[]), public.my_activity_visibility(), public.set_activity_visibility(text),
  public.member_activity_topic_allowed(text), public.member_live_now(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.activity_sign_out(), public.member_activity(uuid[]), public.my_activity_visibility(),
  public.set_activity_visibility(text), public.member_activity_topic_allowed(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.member_live_now(uuid[]) TO anon, authenticated, service_role;
