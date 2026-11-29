CREATE OR REPLACE FUNCTION public.can_view_stream_presence(_stream_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.live_streams s WHERE s.id = _stream_id AND s.seller_id = auth.uid())
    OR EXISTS (SELECT 1 FROM public.live_stream_presence p WHERE p.stream_id = _stream_id AND p.user_id = auth.uid())
    OR EXISTS (SELECT 1 FROM public.stream_moderators m JOIN public.live_streams s ON s.id = _stream_id
               WHERE m.mod_user_id = auth.uid() AND (m.stream_id = _stream_id OR m.host_id = s.seller_id))
  )
$$;
REVOKE ALL ON FUNCTION public.can_view_stream_presence(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_stream_presence(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS "Signed-in users view presence" ON public.live_stream_presence;
CREATE POLICY "Viewers, host and mods view presence" ON public.live_stream_presence
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR public.can_view_stream_presence(stream_id));