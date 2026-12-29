CREATE OR REPLACE FUNCTION public.security_review_stream_can_read(_stream uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.live_streams s WHERE s.id = _stream
      AND public.social_users_unblocked(s.seller_id)
      AND (NOT coalesce(s.is_private,false) OR s.seller_id = auth.uid()
        OR public.security_review_current_collaborator(s.id,auth.uid()))
  )
$function$;
