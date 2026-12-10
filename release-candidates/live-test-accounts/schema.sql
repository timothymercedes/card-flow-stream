-- Designated real-money test accounts, managed from the Owner and Admin portal (owner brief Dec 10 2026).
-- Additive only: two new tables and five new functions; nothing live is replaced. Being on this list charges
-- nobody: real payments also need the Owner's separate approval setting on the server, which this step cannot set.
CREATE TABLE IF NOT EXISTS public.live_test_accounts (
  user_id uuid PRIMARY KEY, added_by uuid NOT NULL, added_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS public.live_test_account_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, user_id uuid NOT NULL, actor_id uuid NOT NULL, actor_role text NOT NULL,
  action text NOT NULL CHECK (action IN ('added','removed')), created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.live_test_accounts ENABLE ROW LEVEL SECURITY;       ALTER TABLE public.live_test_accounts FORCE ROW LEVEL SECURITY;
ALTER TABLE public.live_test_account_events ENABLE ROW LEVEL SECURITY; ALTER TABLE public.live_test_account_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.live_test_accounts, public.live_test_account_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.live_test_accounts, public.live_test_account_events TO service_role;

-- The history can only grow.
CREATE OR REPLACE FUNCTION public.live_test_events_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN RAISE EXCEPTION 'Test account history cannot be changed'; END $$;
DROP TRIGGER IF EXISTS live_test_events_immutable ON public.live_test_account_events;
CREATE TRIGGER live_test_events_immutable BEFORE UPDATE OR DELETE ON public.live_test_account_events
  FOR EACH ROW EXECUTE FUNCTION public.live_test_events_immutable();

-- The caller's current role, read fresh on every call: only the Owner and Admins manage the list.
CREATE OR REPLACE FUNCTION public.live_test_actor_role() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT role::text FROM public.user_roles WHERE user_id = auth.uid() AND role::text IN ('owner','admin')
  ORDER BY CASE role::text WHEN 'owner' THEN 0 ELSE 1 END LIMIT 1 $$;

CREATE OR REPLACE FUNCTION public.live_test_accounts_list() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF public.live_test_actor_role() IS NULL THEN RAISE EXCEPTION 'Owner or Admin access required' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'accounts', coalesce((SELECT jsonb_agg(jsonb_build_object('user_id', a.user_id, 'username', p.username, 'added_at', a.added_at,
        'added_by', (SELECT username FROM public.profiles WHERE id = a.added_by),
        'staff_role', (SELECT r.role::text FROM public.user_roles r WHERE r.user_id = a.user_id AND r.role::text IN ('owner','admin')
                       ORDER BY CASE r.role::text WHEN 'owner' THEN 0 ELSE 1 END LIMIT 1)) ORDER BY a.added_at, a.user_id)
      FROM public.live_test_accounts a LEFT JOIN public.profiles p ON p.id = a.user_id), '[]'::jsonb),
    'history', coalesce((SELECT jsonb_agg(h ORDER BY (h->>'id')::bigint DESC) FROM (
        SELECT jsonb_build_object('id', e.id, 'action', e.action, 'at', e.created_at, 'actor_role', e.actor_role,
          'username', (SELECT username FROM public.profiles WHERE id = e.user_id),
          'actor', (SELECT username FROM public.profiles WHERE id = e.actor_id)) h
        FROM public.live_test_account_events e ORDER BY e.id DESC LIMIT 30) x), '[]'::jsonb));
END $$;

-- Add or remove one account, named by its username or its account id. At most ten accounts.
CREATE OR REPLACE FUNCTION public.live_test_account_set(_account text, _on boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE actor_role text := public.live_test_actor_role(); target uuid; name text := btrim(coalesce(_account, '')); o record;
BEGIN
  IF actor_role IS NULL THEN RAISE EXCEPTION 'Owner or Admin access required' USING ERRCODE = '42501'; END IF;
  IF _on IS NULL OR name = '' THEN RAISE EXCEPTION 'Name an account'; END IF;
  IF name ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    SELECT id INTO target FROM public.profiles WHERE id = name::uuid;
  ELSE
    SELECT id INTO target FROM public.profiles WHERE lower(username) = lower(ltrim(name, '@')) ORDER BY id LIMIT 1;
  END IF;
  IF target IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
  PERFORM pg_advisory_xact_lock(hashtext('live_test_accounts'));
  IF _on THEN
    IF EXISTS (SELECT 1 FROM public.live_test_accounts WHERE user_id = target) THEN RETURN jsonb_build_object('ok', true, 'changed', false); END IF;
    IF (SELECT count(*) FROM public.live_test_accounts) >= 10 THEN RETURN jsonb_build_object('ok', false, 'reason', 'limit'); END IF;
    INSERT INTO public.live_test_accounts(user_id, added_by) VALUES (target, auth.uid());
  ELSE
    DELETE FROM public.live_test_accounts WHERE user_id = target;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', true, 'changed', false); END IF;
  END IF;
  INSERT INTO public.live_test_account_events(user_id, actor_id, actor_role, action) VALUES (target, auth.uid(), actor_role, CASE WHEN _on THEN 'added' ELSE 'removed' END);
  -- The Owner is told whenever an Admin changes the list; a refused notice never blocks the change.
  IF actor_role <> 'owner' THEN
    FOR o IN SELECT DISTINCT user_id FROM public.user_roles WHERE role::text = 'owner' LOOP
      BEGIN PERFORM public.notify_user(_user_id => o.user_id, _type => 'system', _category => 'account',
        _body => 'An Admin ' || CASE WHEN _on THEN 'added an account to' ELSE 'removed an account from' END || ' the real-money test account list.', _link => '/admin/test-accounts');
      EXCEPTION WHEN OTHERS THEN NULL; END;
    END LOOP;
  END IF;
  RETURN jsonb_build_object('ok', true, 'changed', true);
END $$;

REVOKE ALL ON FUNCTION public.live_test_events_immutable(), public.live_test_actor_role(), public.live_test_accounts_list(), public.live_test_account_set(text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.live_test_accounts_list(), public.live_test_account_set(text, boolean) TO authenticated;

-- The three accounts the Owner already designated (Owner as seller, both Admins as buyers), when they exist here.
INSERT INTO public.live_test_accounts(user_id, added_by)
SELECT p.id, 'cebe3c3a-e2ec-4e1f-810d-da8b011da8f6' FROM public.profiles p
WHERE p.id IN ('cebe3c3a-e2ec-4e1f-810d-da8b011da8f6','fb78ba86-4c33-4daf-a9b9-dfa7626ce048','1842c2fb-fbc4-4be1-8030-d381e446cb3a')
  AND EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = 'cebe3c3a-e2ec-4e1f-810d-da8b011da8f6' AND r.role::text = 'owner')
ON CONFLICT DO NOTHING;
