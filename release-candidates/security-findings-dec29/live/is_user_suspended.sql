CREATE OR REPLACE FUNCTION public.is_user_suspended(_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.user_suspensions
    WHERE user_id = _user_id AND active = true
      AND (expires_at IS NULL OR expires_at > now())
  );
$function$;
