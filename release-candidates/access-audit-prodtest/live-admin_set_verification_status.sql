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
