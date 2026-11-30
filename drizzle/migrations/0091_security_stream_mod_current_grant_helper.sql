CREATE OR REPLACE FUNCTION public.security_current_stream_mod(_stream_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT auth.uid() IS NOT NULL AND (
    public.is_stream_staff(_stream_id, auth.uid())
    OR EXISTS (SELECT 1 FROM public.stream_moderators m JOIN public.live_streams s ON s.id = _stream_id
      WHERE m.mod_user_id = auth.uid() AND m.host_id = s.seller_id AND m.grant_source = 'manual'
        AND public.security_actor_active())
  )
$fn$;
REVOKE ALL ON FUNCTION public.security_current_stream_mod(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.security_current_stream_mod(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.can_view_stream_presence(_stream_id uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.live_streams s WHERE s.id = _stream_id AND s.seller_id = auth.uid())
    OR EXISTS (SELECT 1 FROM public.live_stream_presence p WHERE p.stream_id = _stream_id AND p.user_id = auth.uid())
    OR public.security_current_stream_mod(_stream_id)
  )
$function$;

CREATE OR REPLACE FUNCTION public.list_stream_moderators(_stream_id uuid)
 RETURNS TABLE(mod_user_id uuid, mod_username text)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT m.mod_user_id, m.mod_username
  FROM public.stream_moderators m
  JOIN public.live_streams s ON s.id = m.stream_id
  WHERE m.stream_id = _stream_id
    AND m.grant_source IS DISTINCT FROM 'revoked'
    AND auth.uid() IS NOT NULL
    AND (
      s.is_private IS NOT TRUE
      OR s.seller_id = auth.uid()
      OR public.security_current_stream_mod(_stream_id)
      OR public.is_staff_viewer()
    )
  LIMIT 200
$function$;

DROP POLICY IF EXISTS "Bans viewable by involved users" ON public.stream_user_bans;
CREATE POLICY "Bans viewable by involved users" ON public.stream_user_bans FOR SELECT TO authenticated
USING ((banned_user_id = auth.uid()) OR (banned_by = auth.uid())
  OR public.security_current_stream_mod(stream_id)
  OR EXISTS (SELECT 1 FROM public.live_streams s WHERE s.id = stream_user_bans.stream_id AND s.seller_id = auth.uid()));