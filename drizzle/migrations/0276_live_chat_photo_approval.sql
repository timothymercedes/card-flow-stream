-- REVIEW CANDIDATE ONLY. Do not apply without separate Owner approval.
-- Viewer photos in Live chat wait for the show's host or an active moderator. No message, order or payment changes.
ALTER TABLE public.chat_messages
  ADD COLUMN IF NOT EXISTS image_status text,
  ADD COLUMN IF NOT EXISTS image_reviewed_by uuid,
  ADD COLUMN IF NOT EXISTS image_reviewed_at timestamptz;
-- Photos already in chat were visible under the earlier rule and stay visible.
UPDATE public.chat_messages SET image_status='approved' WHERE image_path IS NOT NULL AND image_status IS NULL;
ALTER TABLE public.chat_messages ADD CONSTRAINT chat_messages_image_status_check
  CHECK (image_status IS NULL OR image_status IN ('pending','approved','declined'));
CREATE INDEX IF NOT EXISTS chat_messages_pending_photos_idx ON public.chat_messages(stream_id,created_at DESC) WHERE image_status='pending';

-- The sender never chooses the status: staff photos are approved, every other photo waits.
CREATE OR REPLACE FUNCTION public.chat_messages_photo_review() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 NEW.image_reviewed_by := NULL; NEW.image_reviewed_at := NULL;
 IF NEW.image_path IS NULL THEN NEW.image_status := NULL;
 ELSIF public.is_stream_staff(NEW.stream_id,auth.uid()) THEN NEW.image_status := 'approved';
 ELSE NEW.image_status := 'pending';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.chat_messages_photo_review() FROM public,anon,authenticated;
-- Named to run after the existing validation trigger (triggers fire in name order).
CREATE TRIGGER trg_chat_messages_zz_photo_review BEFORE INSERT ON public.chat_messages
 FOR EACH ROW EXECUTE FUNCTION public.chat_messages_photo_review();

CREATE OR REPLACE FUNCTION public.review_live_chat_photo(_message uuid,_approve boolean) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE m public.chat_messages; decided text;
BEGIN
 SELECT * INTO m FROM public.chat_messages c WHERE c.id=_message FOR UPDATE;
 IF m.id IS NULL OR m.image_path IS NULL OR m.deleted_at IS NOT NULL THEN RAISE EXCEPTION 'That photo is no longer available'; END IF;
 IF NOT public.is_stream_staff(m.stream_id,auth.uid()) THEN RAISE EXCEPTION 'Only this show host or an active moderator can review photos'; END IF;
 -- The first decision stands; a second tap or a second moderator changes nothing.
 IF m.image_status IS DISTINCT FROM 'pending' THEN RETURN coalesce(m.image_status,'approved'); END IF;
 decided := CASE WHEN _approve THEN 'approved' ELSE 'declined' END;
 UPDATE public.chat_messages c SET image_status=decided,image_reviewed_by=auth.uid(),image_reviewed_at=now() WHERE c.id=_message;
 RETURN decided;
END $$;
REVOKE ALL ON FUNCTION public.review_live_chat_photo(uuid,boolean) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.review_live_chat_photo(uuid,boolean) TO authenticated,service_role;
