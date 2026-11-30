CREATE OR REPLACE FUNCTION public.list_stream_moderators(_stream_id uuid)
 RETURNS TABLE(mod_user_id uuid, mod_username text)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT m.mod_user_id, m.mod_username
  FROM public.stream_moderators m
  JOIN public.live_streams s ON s.id = m.stream_id
  WHERE m.stream_id = _stream_id
    AND auth.uid() IS NOT NULL
    AND (
      s.is_private IS NOT TRUE
      OR s.seller_id = auth.uid()
      OR EXISTS (SELECT 1 FROM public.stream_moderators mm WHERE mm.stream_id = _stream_id AND mm.mod_user_id = auth.uid())
      OR public.is_staff_viewer()
    )
  LIMIT 200
$$;
REVOKE EXECUTE ON FUNCTION public.list_stream_moderators(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_stream_moderators(uuid) TO authenticated, service_role;