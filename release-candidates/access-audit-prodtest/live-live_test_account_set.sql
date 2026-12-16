CREATE OR REPLACE FUNCTION public.live_test_account_set(_account text, _on boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
END $function$;
