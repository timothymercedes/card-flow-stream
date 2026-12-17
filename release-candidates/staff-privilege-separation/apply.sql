-- Staff privilege separation (prepared Dec 17 2026; NOT applied).
-- Staff keep every investigation ability, but only inside the Staff Portal. Removes no record.
-- 1. A request counts as "from the Staff Portal" only when the portal's own screens mark it. The mark grants nothing by itself:
--    the staff role, the personal staff code and an account in good standing are still required beside it.
CREATE OR REPLACE FUNCTION private.staff_portal_request() RETURNS boolean LANGUAGE sql STABLE SET search_path TO '' AS $$
  SELECT coalesce((nullif(current_setting('request.headers', true), '')::json ->> 'x-pb-staff-portal'), '') = '1' $$;
REVOKE ALL ON FUNCTION private.staff_portal_request() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.staff_portal_request() TO authenticated, service_role;

-- 2. Posts and Stories of deactivated accounts: staff see them only from the portal, with the code.
ALTER POLICY "Deactivated accounts are hidden" ON public.posts USING ((user_id = ( SELECT auth.uid() AS uid)) OR (NOT private.account_is_deactivated(user_id)) OR ((( SELECT has_role(( SELECT auth.uid() AS uid), 'admin'::app_role) AS has_role) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'owner'::app_role) AS has_role)) AND ( SELECT staff_code_unlocked() AS staff_code_unlocked) AND ( SELECT security_actor_active() AS security_actor_active) AND ( SELECT private.staff_portal_request() AS staff_portal_request)));
ALTER POLICY "Deactivated accounts are hidden" ON public.stories USING ((user_id = ( SELECT auth.uid() AS uid)) OR (NOT private.account_is_deactivated(user_id)) OR ((( SELECT has_role(( SELECT auth.uid() AS uid), 'admin'::app_role) AS has_role) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'owner'::app_role) AS has_role)) AND ( SELECT staff_code_unlocked() AS staff_code_unlocked) AND ( SELECT security_actor_active() AS security_actor_active) AND ( SELECT private.staff_portal_request() AS staff_portal_request)));

-- 3. Full member account records: only from the portal.
ALTER POLICY "Admins read profiles" ON public.profiles USING ((( SELECT has_role(( SELECT auth.uid() AS uid), 'admin'::app_role) AS has_role) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'owner'::app_role) AS has_role)) AND ( SELECT staff_code_unlocked() AS staff_code_unlocked) AND ( SELECT security_actor_active() AS security_actor_active) AND ( SELECT private.staff_portal_request() AS staff_portal_request));

-- 4. Opening any restricted section needs the personal staff code in the database step itself (was: Content Archive only).
CREATE OR REPLACE FUNCTION public.staff_access_open(_category text, _target uuid, _target_ref text, _reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE uid uuid := auth.uid(); r text; sid text := auth.jwt()->>'session_id'; why text := btrim(coalesce(_reason, '')); ref text := left(btrim(coalesce(_target_ref, '')), 200);
  deny text; uname text; tname text; new_id uuid; visits integer;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in required' USING ERRCODE = '42501'; END IF;
  IF _category IS NULL OR _category NOT IN ('private_profile','content_archive','message_review','confidential_record','investigation') OR ref = '' THEN RAISE EXCEPTION 'Unknown restricted section'; END IF;
  r := public.staff_auth_role(uid);
  SELECT username INTO uname FROM public.profiles WHERE id = uid;
  IF _target IS NOT NULL THEN SELECT username INTO tname FROM public.profiles WHERE id = _target; END IF;
  IF r IS NULL THEN deny := 'not_staff';
  ELSIF public.security_actor_active() IS NOT TRUE THEN deny := 'account_restricted';
  ELSIF NOT public.staff_access_role_allowed(_category, r) THEN deny := 'role_not_permitted';
  ELSIF NOT public.staff_code_unlocked() THEN deny := 'staff_code_required';
  ELSIF sid IS NULL OR sid = '' THEN deny := 'no_sign_in_session';
  ELSIF char_length(why) < 10 OR char_length(why) > 1000 OR why !~ '[[:alpha:]]{3}' OR char_length(regexp_replace(why, '(.)\1+', '\1', 'g')) < 6 THEN deny := 'reason_not_meaningful';
  END IF;
  IF deny IS NOT NULL THEN
    -- A flood of refusals from one account is not recorded line by line.
    IF (SELECT count(*) FROM public.staff_access_sessions WHERE staff_id = uid AND outcome = 'denied' AND granted_at > now() - interval '1 hour') < 30 THEN
      INSERT INTO public.staff_access_sessions(staff_id, staff_username, staff_role, category, target_user_id, target_username, target_ref, reason, outcome, deny_reason, auth_session_id, ended_at, end_reason)
      VALUES (uid, uname, coalesce(r, 'none'), _category, _target, tname, ref, left(why, 1000), 'denied', deny, sid, now(), 'denied');
    END IF;
    RETURN jsonb_build_object('ok', false, 'reason', deny);
  END IF;
  UPDATE public.staff_access_sessions SET ended_at = now(), end_reason = 'replaced'
   WHERE staff_id = uid AND category = _category AND target_ref = ref AND outcome = 'granted' AND ended_at IS NULL;
  INSERT INTO public.staff_access_sessions(staff_id, staff_username, staff_role, category, target_user_id, target_username, target_ref, reason, outcome, auth_session_id)
  VALUES (uid, uname, r, _category, _target, tname, ref, why, 'granted', sid) RETURNING id INTO new_id;
  SELECT count(*) INTO visits FROM public.staff_access_sessions WHERE staff_id = uid AND category = _category AND target_ref = ref AND outcome = 'granted';
  RETURN jsonb_build_object('ok', true, 'session', new_id, 'visits', visits, 'expires_at', now() + make_interval(mins => public.staff_access_minutes()), 'role', r);
END $function$;
