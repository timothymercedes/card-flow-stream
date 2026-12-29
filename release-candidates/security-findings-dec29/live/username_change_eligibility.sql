CREATE OR REPLACE FUNCTION public.username_change_eligibility(_user_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT CASE
    WHEN auth.uid() IS DISTINCT FROM _user_id AND NOT (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner'))
      THEN jsonb_build_object('allowed', false, 'reason', 'forbidden')
    WHEN EXISTS (SELECT 1 FROM account_investigations WHERE user_id=_user_id AND status='active' AND override_at IS NULL)
      THEN jsonb_build_object('allowed', false, 'reason', 'under_review')
    WHEN EXISTS (SELECT 1 FROM account_investigations WHERE user_id=_user_id AND override_at IS NULL AND created_at > now() - interval '60 days')
      OR EXISTS (SELECT 1 FROM moderation_reports WHERE subject_user_id=_user_id AND created_at > now() - interval '60 days')
      OR EXISTS (SELECT 1 FROM user_reports WHERE target_type IN ('user','store') AND target_id=_user_id AND created_at > now() - interval '60 days')
      THEN jsonb_build_object('allowed', false, 'reason', 'recent_report', 'available_at', (
        SELECT max(t) + interval '60 days' FROM (
          SELECT created_at t FROM account_investigations WHERE user_id=_user_id AND override_at IS NULL
          UNION ALL SELECT created_at FROM moderation_reports WHERE subject_user_id=_user_id
          UNION ALL SELECT created_at FROM user_reports WHERE target_type IN ('user','store') AND target_id=_user_id) x))
    ELSE COALESCE((
      SELECT jsonb_build_object('allowed', false, 'reason', 'cooldown', 'available_at', max(earliest_permitted_change_at))
      FROM account_investigations
      WHERE user_id=_user_id AND status='closed' AND override_at IS NULL AND earliest_permitted_change_at > now()
      HAVING count(*) > 0), jsonb_build_object('allowed', true))
  END
$function$;
