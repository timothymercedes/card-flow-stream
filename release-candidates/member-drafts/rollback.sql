-- REHEARSAL ONLY. Never delete customer drafts for production recovery.
BEGIN;
DO $$ BEGIN IF EXISTS(SELECT 1 FROM public.member_drafts) THEN RAISE EXCEPTION 'Rollback refused: draft records exist'; END IF; END $$;
DROP FUNCTION public.read_member_drafts(text),public.save_member_draft(uuid,text,jsonb,bigint,uuid),public.remove_member_draft(uuid,bigint);
DROP TABLE public.member_drafts;
COMMIT;