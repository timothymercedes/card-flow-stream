DROP POLICY IF EXISTS "Follows viewable by all" ON public.follows;
CREATE POLICY "Follows visible to participants" ON public.follows
  FOR SELECT TO authenticated
  USING (auth.uid() = follower_id OR auth.uid() = followee_id);

CREATE OR REPLACE FUNCTION public.get_follow_counts(_user uuid)
RETURNS TABLE(followers bigint, following bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT (SELECT count(*) FROM public.follows WHERE followee_id = _user),
         (SELECT count(*) FROM public.follows WHERE follower_id = _user)
$$;
REVOKE ALL ON FUNCTION public.get_follow_counts(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_follow_counts(uuid) TO anon, authenticated, service_role;