CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; CREATE SCHEMA realtime; CREATE SCHEMA t;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT jsonb_build_object('session_id', current_setting('test.sid', true)) $$;
GRANT USAGE ON SCHEMA auth, public, realtime TO anon, authenticated, service_role;
CREATE TABLE realtime.messages (id bigserial PRIMARY KEY, topic text, event text, payload jsonb, private boolean);
ALTER TABLE realtime.messages ENABLE ROW LEVEL SECURITY; GRANT SELECT ON realtime.messages TO authenticated;
CREATE FUNCTION realtime.topic() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_setting('test.topic', true) $$;
CREATE FUNCTION realtime.send(payload jsonb, event text, topic text, private boolean DEFAULT true) RETURNS void LANGUAGE sql SECURITY DEFINER AS $$ INSERT INTO realtime.messages(topic, event, payload, private) VALUES (topic, event, payload, private) $$;
CREATE TABLE public.profiles (id uuid PRIMARY KEY, username text);
CREATE TABLE public.user_messaging_prefs (user_id uuid PRIMARY KEY, read_receipts boolean NOT NULL DEFAULT true, show_presence boolean NOT NULL DEFAULT true, last_active_at timestamptz, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.follows (follower_id uuid, followee_id uuid, PRIMARY KEY (follower_id, followee_id));
CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid, created_at timestamptz DEFAULT now());
CREATE TABLE public.personal_social_identities (user_id uuid PRIMARY KEY, audience text NOT NULL DEFAULT 'only_me');
CREATE TABLE public.live_streams (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid, status text, is_private boolean DEFAULT false);
CREATE TABLE public.message_requests (sender_id uuid, recipient_id uuid, status text);
CREATE TABLE public.account_deactivations (user_id uuid PRIMARY KEY);
CREATE FUNCTION public.account_is_deactivated(_user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT EXISTS (SELECT 1 FROM public.account_deactivations d WHERE d.user_id = _user) $$;
CREATE FUNCTION public.comm_users_blocked(_a uuid, _b uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_blocks b
    WHERE (b.blocker_id = _a AND b.blocked_id = _b) OR (b.blocker_id = _b AND b.blocked_id = _a));
$$;
INSERT INTO public.profiles SELECT ('00000000-0000-4000-8000-00000000000' || n)::uuid, 'member' || n FROM generate_series(1, 7) n;
INSERT INTO public.personal_social_identities VALUES ('00000000-0000-4000-8000-000000000002', 'only_me');
INSERT INTO public.user_messaging_prefs (user_id, show_presence) VALUES ('00000000-0000-4000-8000-000000000004', false);
INSERT INTO public.account_deactivations VALUES ('00000000-0000-4000-8000-000000000006');
-- Rehearsal helpers.
CREATE TABLE t.passed (n serial, label text);
CREATE FUNCTION t.ok(_label text, _cond boolean) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF _cond IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', _label; END IF; INSERT INTO t.passed(label) VALUES (_label); END $$;
CREATE FUNCTION t.m(_n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-4000-8000-00000000000' || _n)::uuid $$;
CREATE FUNCTION t.be(_n int, _sid text DEFAULT 's1') RETURNS void LANGUAGE sql AS $$ SELECT set_config('test.uid', CASE WHEN _n = 0 THEN '' ELSE t.m(_n)::text END, false), set_config('test.sid', _sid, false); $$;
CREATE FUNCTION t.age(_n int, _by interval) RETURNS void LANGUAGE plpgsql AS $$ BEGIN UPDATE public.member_activity_sessions SET last_beat_at = last_beat_at - _by WHERE user_id = t.m(_n); UPDATE public.user_messaging_prefs SET last_active_at = last_active_at - _by WHERE user_id = t.m(_n); END $$;
CREATE FUNCTION t.rings(_event text) RETURNS int LANGUAGE sql AS $$ SELECT count(*)::int FROM realtime.messages WHERE event = _event $$;
CREATE FUNCTION t.sees(_viewer int, _target int) RETURNS boolean LANGUAGE plpgsql AS $$ DECLARE r boolean; BEGIN PERFORM t.be(_viewer); SELECT EXISTS (SELECT 1 FROM public.member_activity(ARRAY[t.m(_target)])) INTO r; RETURN r; END $$;
CREATE FUNCTION t.topic(_n int) RETURNS text LANGUAGE plpgsql AS $$ BEGIN RETURN (SELECT 'activity:' || topic_key FROM public.member_activity_settings WHERE user_id = t.m(_n)); END $$;
