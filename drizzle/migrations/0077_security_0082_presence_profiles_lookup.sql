DROP POLICY IF EXISTS "Presence viewable by all" ON public.live_stream_presence;
CREATE POLICY "Signed-in users view presence" ON public.live_stream_presence
  FOR SELECT TO authenticated USING (true);
REVOKE SELECT ON public.live_stream_presence FROM anon;

CREATE OR REPLACE FUNCTION public.live_stream_viewer_counts(_stream_ids uuid[])
RETURNS TABLE(stream_id uuid, viewers integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT p.stream_id, count(*)::int
  FROM public.live_stream_presence p
  WHERE p.stream_id = ANY(_stream_ids[1:200])
    AND p.last_seen_at >= now() - interval '90 seconds'
  GROUP BY p.stream_id
$$;
REVOKE ALL ON FUNCTION public.live_stream_viewer_counts(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.live_stream_viewer_counts(uuid[]) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.public_profiles_by_ids(_ids uuid[])
 RETURNS TABLE(id uuid, username text, avatar_url text, public_id text, is_seller boolean, seller_status text, buyer_verified boolean, phone_verified boolean)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT id, username, avatar_url, public_id, is_seller, seller_status,
         buyer_verified, phone_verified
  FROM public.profiles
  WHERE id = ANY(_ids[1:200])
    AND (auth.uid() IS NOT NULL OR is_seller IS TRUE)
$function$;