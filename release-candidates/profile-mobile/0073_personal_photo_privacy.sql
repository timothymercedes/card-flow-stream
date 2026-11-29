-- UNAPPLIED. Separate profile/mobile proposal, independent of security-eight/0072.
-- Does not unlock uploads, visitors, change bucket flags or move/delete any files.
BEGIN;
DO $preflight$
BEGIN
  IF to_regclass('public.personal_social_media') IS NULL OR to_regclass('public.personal_social_posts') IS NULL
    OR to_regclass('public.personal_social_identities') IS NULL OR to_regprocedure('public.is_user_suspended(uuid)') IS NULL THEN
    RAISE EXCEPTION 'Personal photo prerequisites need review';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM storage.buckets WHERE id='personal-profile-media' AND NOT public) THEN
    RAISE EXCEPTION 'Existing personal media bucket must be private';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='public.personal_social_media'::regclass AND relrowsecurity)
    OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='storage.objects'::regclass AND relrowsecurity) THEN
    RAISE EXCEPTION 'Owner/media RLS prerequisite missing';
  END IF;
END;
$preflight$;

ALTER TABLE public.personal_social_media ADD COLUMN IF NOT EXISTS photo_visibility text NOT NULL DEFAULT 'inherit';
ALTER TABLE public.personal_social_media DROP CONSTRAINT IF EXISTS personal_photo_visibility_values;
ALTER TABLE public.personal_social_media ADD CONSTRAINT personal_photo_visibility_values CHECK(photo_visibility IN ('inherit','public','only_me'));
-- Existing images inherit their existing parent; never auto-publish or hide historical posts.
-- Column-only owner changes happen through the caller-derived function, not arbitrary row UPDATEs.
CREATE OR REPLACE FUNCTION public.set_personal_photo_visibility(_media_id uuid,_visibility text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE m public.personal_social_media;
BEGIN
  IF auth.uid() IS NULL OR public.is_user_suspended(auth.uid()) THEN RAISE EXCEPTION 'Owner authorization required'; END IF;
  IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=auth.uid() AND deleted_at IS NULL AND (banned_until IS NULL OR banned_until<=now())) THEN
    RAISE EXCEPTION 'Active owner authorization required';
  END IF;
  IF _visibility IS NULL OR _visibility NOT IN ('inherit','public','only_me') THEN RAISE EXCEPTION 'Invalid photo visibility'; END IF;
  SELECT * INTO m FROM public.personal_social_media WHERE id=_media_id AND user_id=auth.uid() FOR UPDATE;
  IF NOT FOUND OR m.kind<>'image' OR m.slot<>'post' OR m.post_id IS NULL
    OR NOT EXISTS(SELECT 1 FROM public.personal_social_posts WHERE id=m.post_id AND user_id=auth.uid()) THEN
    RAISE EXCEPTION 'Owned post photograph required';
  END IF;
  UPDATE public.personal_social_media SET photo_visibility=_visibility WHERE id=m.id AND user_id=auth.uid();
END;
$$;
REVOKE ALL ON FUNCTION public.set_personal_photo_visibility(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.set_personal_photo_visibility(uuid,text) TO authenticated;
GRANT ALL ON public.personal_social_media TO service_role;

-- Keep table and direct-storage reads owner-only even for Public photos. Visitor
-- bytes go through /api/personal-media after fresh profile + parent + photo checks.
DROP POLICY IF EXISTS "Personal photos retain owner-only table reads" ON public.personal_social_media;
CREATE POLICY "Personal photos retain owner-only table reads" ON public.personal_social_media AS RESTRICTIVE FOR SELECT TO PUBLIC
USING(auth.uid()=user_id);
DROP POLICY IF EXISTS "Personal photos retain private storage reads" ON storage.objects;
CREATE POLICY "Personal photos retain private storage reads" ON storage.objects AS RESTRICTIVE FOR SELECT TO PUBLIC
USING(bucket_id<>'personal-profile-media' OR (auth.uid() IS NOT NULL AND (storage.foldername(name))[1]=auth.uid()::text));
DO $verify$
BEGIN
  IF has_function_privilege('anon','public.set_personal_photo_visibility(uuid,text)','EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous photo mutation grant';
  END IF;
END;
$verify$;
COMMIT;