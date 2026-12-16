-- Rehearsal and undo of the two replaced steps: puts back exactly what ran before. Removes no record.
CREATE OR REPLACE FUNCTION public.admin_set_verification_status(_target_user uuid, _status text, _reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _caller uuid := auth.uid(); _username text;
BEGIN
  IF _caller IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT (public.has_role(_caller,'admin') OR public.has_role(_caller,'owner') OR public.has_role(_caller,'moderator')) THEN
    RAISE EXCEPTION 'Insufficient permissions';
  END IF;
  IF _target_user = _caller THEN RAISE EXCEPTION 'You cannot change your own verification status'; END IF;
  IF NOT public.staff_code_unlocked() THEN RAISE EXCEPTION 'Enter your staff access code'; END IF;
  IF public.has_role(_target_user,'owner') AND NOT public.has_role(_caller,'owner') THEN RAISE EXCEPTION 'Only another Owner can review Owner verification'; END IF;
  IF _status NOT IN ('approved','denied','reverify_required','pending') THEN
    RAISE EXCEPTION 'Invalid status';
  END IF;

  SELECT username INTO _username FROM public.profiles WHERE id = _target_user;

  UPDATE public.profiles
  SET verification_status = _status,
      verified_at = CASE WHEN _status = 'approved' THEN COALESCE(verified_at, now()) ELSE verified_at END,
      live_verified = CASE WHEN _status = 'approved' THEN true
                           WHEN _status IN ('denied','reverify_required') THEN false
                           ELSE live_verified END,
      seller_status = CASE
        WHEN _status = 'approved' AND seller_status IN ('pending','none') THEN 'approved'
        WHEN _status = 'denied' AND seller_status = 'pending' THEN 'denied'
        WHEN _status = 'reverify_required' AND seller_status = 'approved' THEN 'pending'
        ELSE seller_status END,
      verification_reason = _reason,
      verification_history = verification_history || jsonb_build_object(
        'event',_status,'by',_caller,'reason',_reason,'at',now()
      )
  WHERE id = _target_user;

  BEGIN
    INSERT INTO public.notifications (user_id, sender_id, type, body, link)
  VALUES (
    _target_user, _caller,
    'verification',
    CASE _status
      WHEN 'approved' THEN '✅ Your account is verified! You can now host & sell.'
      WHEN 'denied' THEN '❌ Verification denied' || COALESCE(': ' || _reason, '')
      WHEN 'reverify_required' THEN '⚠️ Re-verification required' || COALESCE(': ' || _reason, '')
      ELSE 'Verification updated'
    END,
    '/profile'
  );
  EXCEPTION WHEN OTHERS THEN NULL; -- a notice never blocks the action
  END;
END;
$function$;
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
