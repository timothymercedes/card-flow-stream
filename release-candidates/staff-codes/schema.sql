-- CANDIDATE ONLY. Not applied anywhere. Personal staff authorization codes: one private six-digit code per staff
-- account, stored only as a salted bcrypt hash, checked only inside the database functions below.
-- Adds three new tables and their functions; changes no existing table, policy, function or grant.

CREATE TABLE public.staff_auth_codes (
  user_id uuid PRIMARY KEY,
  code_hash text,                              -- bcrypt with its own salt; NULL = no usable code
  failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  last_failed_at timestamptz,
  locked_until timestamptz,                    -- always a time: there is no permanent lock
  set_at timestamptz,
  reset_at timestamptz,                        -- set when the Owner cancels the code
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- One row per signed-in session that has entered the right code. Short-lived, removed on lock or reset.
CREATE TABLE public.staff_auth_unlocks (
  user_id uuid NOT NULL,
  session_id text NOT NULL,
  unlocked_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (user_id, session_id)
);
-- Security history: who, when, what happened. Never the code, never a device fingerprint or address.
CREATE TABLE public.staff_auth_code_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL,
  actor_id uuid NOT NULL,
  event text NOT NULL CHECK (event IN ('code_set','code_changed','verify_ok','verify_failed','locked_out','verify_blocked','recovered','owner_reset','locked_by_user','reset_requested','reset_declined')),
  staff_role text,
  lock_minutes integer,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- A forgotten code: the staff member asks, only the Owner decides. Never holds a code.
CREATE TABLE public.staff_auth_reset_requests (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','declined')),
  requested_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by uuid,
  decision_reason text
);
CREATE UNIQUE INDEX staff_auth_reset_requests_one_pending ON public.staff_auth_reset_requests (user_id) WHERE status = 'pending';
CREATE INDEX staff_auth_code_events_user_idx ON public.staff_auth_code_events (user_id, created_at DESC);

-- Nobody reads or writes these tables directly, staff and the Owner included.
REVOKE ALL ON public.staff_auth_codes, public.staff_auth_unlocks, public.staff_auth_code_events, public.staff_auth_reset_requests FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.staff_auth_codes, public.staff_auth_unlocks, public.staff_auth_code_events, public.staff_auth_reset_requests TO service_role;
ALTER TABLE public.staff_auth_reset_requests ENABLE ROW LEVEL SECURITY; ALTER TABLE public.staff_auth_reset_requests FORCE ROW LEVEL SECURITY;
ALTER TABLE public.staff_auth_codes ENABLE ROW LEVEL SECURITY;        ALTER TABLE public.staff_auth_codes FORCE ROW LEVEL SECURITY;
ALTER TABLE public.staff_auth_unlocks ENABLE ROW LEVEL SECURITY;      ALTER TABLE public.staff_auth_unlocks FORCE ROW LEVEL SECURITY;
ALTER TABLE public.staff_auth_code_events ENABLE ROW LEVEL SECURITY;  ALTER TABLE public.staff_auth_code_events FORCE ROW LEVEL SECURITY;

-- History is append-only for everyone.
CREATE FUNCTION public.staff_auth_events_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN RAISE EXCEPTION 'Staff authorization history cannot be changed or removed'; END $$;
CREATE TRIGGER staff_auth_code_events_immutable BEFORE UPDATE OR DELETE ON public.staff_auth_code_events
  FOR EACH ROW EXECUTE FUNCTION public.staff_auth_events_immutable();
CREATE TRIGGER staff_auth_code_events_no_truncate BEFORE TRUNCATE ON public.staff_auth_code_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.staff_auth_events_immutable();

-- ---- internal helpers (not callable by members) ---------------------------------------------------
-- The caller's highest current staff role, read fresh from user_roles on every call.
CREATE FUNCTION public.staff_auth_role(_uid uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT role::text FROM public.user_roles WHERE user_id = _uid AND role::text IN ('owner','admin','moderator','support')
  ORDER BY array_position(ARRAY['owner','admin','moderator','support'], role::text) LIMIT 1 $$;

-- A code counts only if it was set after the person's current staff role began: someone removed and
-- later reinstated must set a new one.
CREATE FUNCTION public.staff_auth_code_valid(_uid uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.staff_auth_codes c WHERE c.user_id = _uid AND c.code_hash IS NOT NULL
    AND c.set_at >= (SELECT min(r.created_at) FROM public.user_roles r WHERE r.user_id = _uid AND r.role::text IN ('owner','admin','moderator','support'))) $$;

-- Escalating temporary lockouts. The longest is one hour; none is permanent.
CREATE FUNCTION public.staff_auth_lock_minutes(_failed integer) RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE WHEN _failed < 3 THEN 0 WHEN _failed = 3 THEN 1 WHEN _failed = 4 THEN 5 WHEN _failed = 5 THEN 15 WHEN _failed = 6 THEN 30 ELSE 60 END $$;

CREATE FUNCTION public.staff_auth_code_problem(_code text, _confirm text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE
    WHEN _code IS NULL OR _code !~ '^[0-9]{6}$' THEN 'Use exactly 6 digits.'
    WHEN (SELECT count(DISTINCT ch) FROM regexp_split_to_table(_code, '') ch) < 3 THEN 'Use at least 3 different digits.'
    WHEN _code IN ('123456','234567','345678','456789','567890','012345','654321','765432','876543','987654','098765','543210') THEN 'Choose a code that is harder to guess.'
    WHEN _code IS DISTINCT FROM _confirm THEN 'The two entries do not match.'
  END $$;

CREATE FUNCTION public.staff_auth_log(_uid uuid, _event text, _role text, _minutes integer DEFAULT NULL) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.staff_auth_code_events(user_id, actor_id, event, staff_role, lock_minutes) VALUES (_uid, coalesce(auth.uid(), _uid), _event, _role, _minutes) $$;

-- One attempt at the code. Wrong attempts are counted and saved (this function never raises for a wrong
-- code, so the count is not rolled back). During a lockout the code is not even compared.
CREATE FUNCTION public.staff_auth_attempt(_uid uuid, _code text, _role text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE c public.staff_auth_codes; n integer; mins integer; until timestamptz;
BEGIN
  SELECT * INTO c FROM public.staff_auth_codes WHERE user_id = _uid FOR UPDATE;
  IF NOT FOUND OR NOT public.staff_auth_code_valid(_uid) THEN RETURN jsonb_build_object('ok', false, 'reason', 'no_code'); END IF;
  IF c.locked_until IS NOT NULL AND c.locked_until > now() THEN
    PERFORM public.staff_auth_log(_uid, 'verify_blocked', _role);
    RETURN jsonb_build_object('ok', false, 'reason', 'locked', 'locked_until', c.locked_until);
  END IF;
  n := CASE WHEN c.last_failed_at IS NOT NULL AND c.last_failed_at < now() - interval '24 hours' THEN 0 ELSE c.failed_attempts END;
  IF _code IS NOT NULL AND c.code_hash = extensions.crypt(_code, c.code_hash) THEN
    UPDATE public.staff_auth_codes SET failed_attempts = 0, last_failed_at = NULL, locked_until = NULL, updated_at = now() WHERE user_id = _uid;
    PERFORM public.staff_auth_log(_uid, 'verify_ok', _role);
    RETURN jsonb_build_object('ok', true);
  END IF;
  n := n + 1; mins := public.staff_auth_lock_minutes(n);
  until := CASE WHEN mins > 0 THEN now() + make_interval(mins => mins) END;
  UPDATE public.staff_auth_codes SET failed_attempts = n, last_failed_at = now(), locked_until = until, updated_at = now() WHERE user_id = _uid;
  PERFORM public.staff_auth_log(_uid, 'verify_failed', _role);
  IF mins > 0 THEN PERFORM public.staff_auth_log(_uid, 'locked_out', _role, mins); END IF;
  RETURN jsonb_build_object('ok', false, 'reason', CASE WHEN mins > 0 THEN 'locked' ELSE 'wrong' END, 'locked_until', until, 'tries_before_lock', greatest(0, 3 - n));
END $$;

CREATE FUNCTION public.staff_auth_store(_uid uuid, _code text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE sid text := auth.jwt()->>'session_id';
BEGIN
  INSERT INTO public.staff_auth_codes(user_id, code_hash, set_at) VALUES (_uid, extensions.crypt(_code, extensions.gen_salt('bf', 12)), now())
  ON CONFLICT (user_id) DO UPDATE SET code_hash = EXCLUDED.code_hash, set_at = now(), reset_at = NULL, failed_attempts = 0, last_failed_at = NULL, locked_until = NULL, updated_at = now();
  -- Every other signed-in session must enter the new code; this one just proved itself.
  DELETE FROM public.staff_auth_unlocks WHERE user_id = _uid;
  IF sid IS NOT NULL THEN INSERT INTO public.staff_auth_unlocks(user_id, session_id, expires_at) VALUES (_uid, sid, now() + interval '12 hours'); END IF;
END $$;

-- Seconds since this session last confirmed an authenticator-app code (NULL if it never did).
CREATE FUNCTION public.staff_auth_totp_age() RETURNS integer LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT (extract(epoch FROM now()) - max((e->>'timestamp')::bigint))::integer
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(auth.jwt()->'amr') = 'array' THEN auth.jwt()->'amr' ELSE '[]'::jsonb END) e
  WHERE e->>'method' = 'totp' AND auth.jwt()->>'aal' = 'aal2' $$;

-- ---- what signed-in staff may call ----------------------------------------------------------------
-- True only for: a current staff role + a valid personal code + this session entered it and it has not expired.
CREATE FUNCTION public.staff_code_unlocked() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL AND public.staff_auth_role(auth.uid()) IS NOT NULL AND public.staff_auth_code_valid(auth.uid())
    AND EXISTS (SELECT 1 FROM public.staff_auth_unlocks u WHERE u.user_id = auth.uid() AND u.session_id = auth.jwt()->>'session_id' AND u.expires_at > now()) $$;

CREATE FUNCTION public.staff_code_status() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); r text; c public.staff_auth_codes; valid boolean;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  r := public.staff_auth_role(uid);
  IF r IS NULL THEN RETURN jsonb_build_object('is_staff', false); END IF;
  SELECT * INTO c FROM public.staff_auth_codes WHERE user_id = uid;
  valid := public.staff_auth_code_valid(uid);
  RETURN jsonb_build_object('is_staff', true, 'role', r, 'has_code', valid, 'was_reset', (c.reset_at IS NOT NULL AND c.code_hash IS NULL),
    'reset_pending', EXISTS (SELECT 1 FROM public.staff_auth_reset_requests q WHERE q.user_id = uid AND q.status = 'pending'),
    'locked_until', CASE WHEN valid AND c.locked_until > now() THEN c.locked_until END, 'unlocked', public.staff_code_unlocked());
END $$;

-- First code, or a change of code (which needs the current one).
CREATE FUNCTION public.staff_code_set(_code text, _confirm text, _current text DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); r text; problem text; had boolean; res jsonb;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  r := public.staff_auth_role(uid);
  IF r IS NULL THEN RAISE EXCEPTION 'Staff access required'; END IF;
  problem := public.staff_auth_code_problem(_code, _confirm);
  IF problem IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'invalid', 'message', problem); END IF;
  had := public.staff_auth_code_valid(uid);
  IF had THEN
    res := public.staff_auth_attempt(uid, _current, r);
    IF NOT (res->>'ok')::boolean THEN RETURN res; END IF;
  END IF;
  PERFORM public.staff_auth_store(uid, _code);
  PERFORM public.staff_auth_log(uid, CASE WHEN had THEN 'code_changed' ELSE 'code_set' END, r);
  RETURN jsonb_build_object('ok', true);
END $$;

CREATE FUNCTION public.staff_code_verify(_code text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); r text; sid text := auth.jwt()->>'session_id'; res jsonb;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  r := public.staff_auth_role(uid);
  IF r IS NULL THEN RAISE EXCEPTION 'Staff access required'; END IF;
  IF sid IS NULL THEN RAISE EXCEPTION 'Sign in again to continue'; END IF;
  res := public.staff_auth_attempt(uid, _code, r);
  IF (res->>'ok')::boolean THEN
    INSERT INTO public.staff_auth_unlocks(user_id, session_id, expires_at) VALUES (uid, sid, now() + interval '12 hours')
    ON CONFLICT (user_id, session_id) DO UPDATE SET unlocked_at = now(), expires_at = EXCLUDED.expires_at;
  END IF;
  RETURN res;
END $$;

-- The Owner's own forgotten code: only straight after confirming the authenticator app again in this session (10 minutes).
CREATE FUNCTION public.staff_code_recover(_code text, _confirm text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); r text; problem text; age integer;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  r := public.staff_auth_role(uid);
  IF r IS NULL THEN RAISE EXCEPTION 'Staff access required'; END IF;
  -- Staff need the Owner's approval. Only the Owner, whom nobody else can approve, recovers with the authenticator app.
  IF r <> 'owner' THEN RETURN jsonb_build_object('ok', false, 'reason', 'owner_approval', 'message', 'Ask the Owner to approve a reset of your code.'); END IF;
  age := public.staff_auth_totp_age();
  IF age IS NULL OR age > 600 OR age < -60 THEN RETURN jsonb_build_object('ok', false, 'reason', 'reverify', 'message', 'Confirm your authenticator app again, then set a new code within 10 minutes.'); END IF;
  problem := public.staff_auth_code_problem(_code, _confirm);
  IF problem IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'invalid', 'message', problem); END IF;
  PERFORM public.staff_auth_store(uid, _code);
  PERFORM public.staff_auth_log(uid, 'recovered', r);
  RETURN jsonb_build_object('ok', true);
END $$;

-- Leaving the staff area: this session must enter the code again.
CREATE FUNCTION public.staff_code_lock() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); n integer;
BEGIN
  IF uid IS NULL THEN RETURN; END IF;
  DELETE FROM public.staff_auth_unlocks WHERE user_id = uid AND session_id = auth.jwt()->>'session_id';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n > 0 THEN PERFORM public.staff_auth_log(uid, 'locked_by_user', public.staff_auth_role(uid)); END IF;
END $$;

-- ---- Owner only ------------------------------------------------------------------------------------
CREATE FUNCTION public.staff_auth_require_owner() RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid();
BEGIN
  IF uid IS NULL OR NOT public.has_role(uid, 'owner'::public.app_role) THEN RAISE EXCEPTION 'Owner access required'; END IF;
  IF NOT public.staff_code_unlocked() THEN RAISE EXCEPTION 'Enter your authorization code first'; END IF;
  RETURN uid;
END $$;

-- Notices use the accepted 'system' kind and swallow their own failure: an undelivered notice must never block a reset.
-- The one place a code is cancelled for someone else: old code and every unlocked session end at once,
-- any open request is closed as approved, it is recorded and the person is told.
CREATE FUNCTION public.staff_auth_cancel_code(_target uuid, _owner uuid, _role text, _reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.staff_auth_codes(user_id, code_hash, reset_at) VALUES (_target, NULL, now())
  ON CONFLICT (user_id) DO UPDATE SET code_hash = NULL, reset_at = now(), failed_attempts = 0, last_failed_at = NULL, locked_until = NULL, updated_at = now();
  DELETE FROM public.staff_auth_unlocks WHERE user_id = _target;
  UPDATE public.staff_auth_reset_requests SET status = 'approved', decided_at = now(), decided_by = _owner, decision_reason = _reason WHERE user_id = _target AND status = 'pending';
  INSERT INTO public.staff_auth_code_events(user_id, actor_id, event, staff_role) VALUES (_target, _owner, 'owner_reset', _role);
  BEGIN PERFORM public.notify_user(_user_id => _target, _type => 'system', _category => 'account',
    _body => 'The Owner reset your staff access code. Your old code no longer works. Create a new one the next time you open the staff area.', _link => '/admin'); EXCEPTION WHEN OTHERS THEN NULL; END;
END $$;

-- A staff member who forgot their code asks for a reset. Nothing changes until the Owner approves.
CREATE FUNCTION public.staff_code_request_reset() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); r text; o record;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  r := public.staff_auth_role(uid);
  IF r IS NULL THEN RAISE EXCEPTION 'Staff access required'; END IF;
  IF r = 'owner' THEN RETURN jsonb_build_object('ok', false, 'reason', 'reverify', 'message', 'As the Owner, confirm your authenticator app to choose a new code.'); END IF;
  IF NOT public.staff_auth_code_valid(uid) THEN RETURN jsonb_build_object('ok', false, 'reason', 'no_code'); END IF;
  IF EXISTS (SELECT 1 FROM public.staff_auth_reset_requests WHERE user_id = uid AND status = 'pending') THEN RETURN jsonb_build_object('ok', false, 'reason', 'pending', 'message', 'Your request is already waiting for the Owner.'); END IF;
  IF (SELECT count(*) FROM public.staff_auth_reset_requests WHERE user_id = uid AND requested_at > now() - interval '24 hours') >= 3 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'pending', 'message', 'You have asked three times today. Please speak to the Owner.'); END IF;
  INSERT INTO public.staff_auth_reset_requests(user_id) VALUES (uid);
  PERFORM public.staff_auth_log(uid, 'reset_requested', r);
  FOR o IN SELECT DISTINCT user_id FROM public.user_roles WHERE role::text = 'owner' LOOP
    BEGIN PERFORM public.notify_user(_user_id => o.user_id, _type => 'system', _category => 'account',
      _body => 'A staff member asked for their staff access code to be reset. Only you can approve it.', _link => '/admin'); EXCEPTION WHEN OTHERS THEN NULL; END;
  END LOOP;
  RETURN jsonb_build_object('ok', true);
END $$;

CREATE FUNCTION public.staff_code_reset_requests() RETURNS TABLE(id bigint, user_id uuid, staff_role text, status text, requested_at timestamptz, decided_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.staff_auth_require_owner();
  RETURN QUERY SELECT q.id, q.user_id, public.staff_auth_role(q.user_id), q.status, q.requested_at, q.decided_at FROM public.staff_auth_reset_requests q
    ORDER BY (q.status = 'pending') DESC, q.id DESC LIMIT 100;
END $$;

-- Only the Owner approves or declines. Approving cancels the code; the person then creates a new one themselves.
CREATE FUNCTION public.staff_code_owner_decide_reset(_request bigint, _approve boolean, _reason text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := public.staff_auth_require_owner(); q public.staff_auth_reset_requests; r text;
BEGIN
  SELECT * INTO q FROM public.staff_auth_reset_requests WHERE id = _request FOR UPDATE;
  IF NOT FOUND OR q.status <> 'pending' THEN RAISE EXCEPTION 'That request is no longer waiting'; END IF;
  IF length(btrim(coalesce(_reason, ''))) < 5 THEN RAISE EXCEPTION 'Give a short reason for the reset'; END IF;
  r := public.staff_auth_role(q.user_id);
  IF _approve IS TRUE AND r IS NOT NULL AND q.user_id <> uid THEN
    PERFORM public.staff_auth_cancel_code(q.user_id, uid, r, btrim(_reason));
  ELSE
    UPDATE public.staff_auth_reset_requests SET status = 'declined', decided_at = now(), decided_by = uid, decision_reason = btrim(_reason) WHERE id = _request;
    INSERT INTO public.staff_auth_code_events(user_id, actor_id, event, staff_role) VALUES (q.user_id, uid, 'reset_declined', r);
    BEGIN PERFORM public.notify_user(_user_id => q.user_id, _type => 'system', _category => 'account',
      _body => 'The Owner did not approve your staff access code reset. Your current code still works.', _link => '/admin'); EXCEPTION WHEN OTHERS THEN NULL; END;
  END IF;
  RETURN jsonb_build_object('ok', true, 'approved', (_approve IS TRUE AND r IS NOT NULL AND q.user_id <> uid));
END $$;

-- Cancels a staff member's code at once. The Owner never sees or chooses the new one.
CREATE FUNCTION public.staff_code_owner_reset(_target uuid, _reason text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := public.staff_auth_require_owner(); r text;
BEGIN
  IF _target IS NULL OR _target = uid THEN RAISE EXCEPTION 'To replace your own code, use Forgot code'; END IF;
  r := public.staff_auth_role(_target);
  IF r IS NULL THEN RAISE EXCEPTION 'That account has no staff role'; END IF;
  IF length(btrim(coalesce(_reason, ''))) < 5 THEN RAISE EXCEPTION 'Give a short reason for the reset'; END IF;
  PERFORM public.staff_auth_cancel_code(_target, uid, r, btrim(_reason));
  RETURN jsonb_build_object('ok', true);
END $$;

CREATE FUNCTION public.staff_code_overview() RETURNS TABLE(user_id uuid, staff_role text, has_code boolean, was_reset boolean, locked_until timestamptz, set_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.staff_auth_require_owner();
  RETURN QUERY SELECT s.user_id, public.staff_auth_role(s.user_id), public.staff_auth_code_valid(s.user_id), (c.reset_at IS NOT NULL AND c.code_hash IS NULL),
      CASE WHEN c.locked_until > now() THEN c.locked_until END, c.set_at
    FROM (SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role::text IN ('owner','admin','moderator','support')) s
    LEFT JOIN public.staff_auth_codes c ON c.user_id = s.user_id;
END $$;

CREATE FUNCTION public.staff_code_events(_limit integer DEFAULT 100) RETURNS TABLE(id bigint, user_id uuid, actor_id uuid, event text, staff_role text, lock_minutes integer, created_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.staff_auth_require_owner();
  RETURN QUERY SELECT e.id, e.user_id, e.actor_id, e.event, e.staff_role, e.lock_minutes, e.created_at FROM public.staff_auth_code_events e ORDER BY e.id DESC LIMIT least(greatest(coalesce(_limit, 100), 1), 500);
END $$;

-- Functions are callable by nobody unless listed here.
REVOKE ALL ON FUNCTION public.staff_auth_events_immutable(), public.staff_auth_role(uuid), public.staff_auth_code_valid(uuid), public.staff_auth_lock_minutes(integer),
  public.staff_auth_code_problem(text, text), public.staff_auth_log(uuid, text, text, integer), public.staff_auth_attempt(uuid, text, text), public.staff_auth_store(uuid, text),
  public.staff_auth_totp_age(), public.staff_auth_require_owner(), public.staff_code_unlocked(), public.staff_code_status(), public.staff_code_set(text, text, text),
  public.staff_code_verify(text), public.staff_code_recover(text, text), public.staff_code_lock(), public.staff_code_owner_reset(uuid, text), public.staff_code_overview(),
  public.staff_code_events(integer), public.staff_auth_cancel_code(uuid, uuid, text, text), public.staff_code_request_reset(), public.staff_code_reset_requests(),
  public.staff_code_owner_decide_reset(bigint, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.staff_code_unlocked(), public.staff_code_status(), public.staff_code_set(text, text, text), public.staff_code_verify(text),
  public.staff_code_recover(text, text), public.staff_code_lock(), public.staff_code_owner_reset(uuid, text), public.staff_code_overview(), public.staff_code_events(integer),
  public.staff_code_request_reset(), public.staff_code_reset_requests(), public.staff_code_owner_decide_reset(bigint, boolean, text)
  TO authenticated, service_role;
