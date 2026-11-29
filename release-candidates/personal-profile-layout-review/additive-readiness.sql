-- REVIEW ONLY. Not imported, registered, approved, or applied to shared data.
-- Additive readiness delta; does NOT enable visitors or change storage/RLS/grants.
BEGIN;
ALTER TABLE public.personal_social_identities
  ADD COLUMN IF NOT EXISTS public_location text
  CHECK (public_location IS NULL OR length(public_location) <= 120);
COMMENT ON COLUMN public.personal_social_identities.public_location IS
  'Explicitly chosen social location only. Never populate from shipping/contact addresses.';
ALTER TABLE public.personal_social_comments
  ADD COLUMN IF NOT EXISTS parent_comment_id uuid
  REFERENCES public.personal_social_comments(id) ON DELETE RESTRICT;
CREATE OR REPLACE FUNCTION public.guard_personal_reply_parent()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.parent_comment_id IS DISTINCT FROM OLD.parent_comment_id THEN
    RAISE EXCEPTION 'Reply parent is immutable';
  END IF;
  IF NEW.parent_comment_id IS NOT NULL AND
    (NEW.parent_comment_id = NEW.id OR NOT EXISTS (
      SELECT 1 FROM public.personal_social_comments c
      WHERE c.id = NEW.parent_comment_id AND c.post_id = NEW.post_id
    )) THEN RAISE EXCEPTION 'Reply parent must belong to the same post'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_personal_reply_parent() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS personal_reply_parent_guard ON public.personal_social_comments;
CREATE TRIGGER personal_reply_parent_guard BEFORE INSERT OR UPDATE
  ON public.personal_social_comments FOR EACH ROW EXECUTE FUNCTION public.guard_personal_reply_parent();
-- Keep candidate moderation private and fail-closed; no automatic legacy approvals.
ALTER TABLE public.personal_social_posts
  ADD COLUMN IF NOT EXISTS review_state text NOT NULL DEFAULT 'pending'
  CHECK (review_state IN ('pending','approved','rejected','removed'));
ALTER TABLE public.personal_social_media
  ADD COLUMN IF NOT EXISTS review_state text NOT NULL DEFAULT 'pending'
  CHECK (review_state IN ('pending','approved','rejected','removed'));
COMMIT;