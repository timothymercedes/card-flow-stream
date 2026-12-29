CREATE OR REPLACE FUNCTION public.is_bazaar_admin(_uid uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT (auth.uid() IS NULL OR _uid = auth.uid() OR auth.role() = 'service_role')
     AND (public.has_role(_uid,'admin') OR public.has_role(_uid,'owner'))
$function$;
