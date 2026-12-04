CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role app_role)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.user_roles r JOIN auth.users u ON u.id=r.user_id
    WHERE r.user_id=_user_id AND r.role=_role AND u.deleted_at IS NULL
      AND (u.banned_until IS NULL OR u.banned_until <= now()))
    AND NOT public.is_user_suspended(_user_id);
$function$

