CREATE OR REPLACE FUNCTION public.bazaar_store_role_in(_store uuid, _uid uuid, _roles text[])
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT (auth.uid() IS NULL OR auth.role() = 'service_role' OR (_uid = auth.uid() AND public.security_actor_active()))
     AND (EXISTS (SELECT 1 FROM public.bazaar_stores s WHERE s.id = _store AND s.owner_id = _uid)
       OR EXISTS (SELECT 1 FROM public.bazaar_store_members m WHERE m.store_id = _store AND m.user_id = _uid AND m.role = ANY(_roles)))
$function$;
