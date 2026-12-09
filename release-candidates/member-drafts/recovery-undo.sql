BEGIN;
GRANT SELECT ON public.member_drafts TO authenticated;
GRANT EXECUTE ON FUNCTION public.read_member_drafts(text), public.save_member_draft(uuid,text,jsonb,bigint,uuid), public.remove_member_draft(uuid,bigint) TO authenticated;
COMMIT;