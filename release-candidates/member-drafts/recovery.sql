-- Production-safe switch-off: keeps every draft and tombstone unchanged.
BEGIN;
REVOKE SELECT ON public.member_drafts FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.read_member_drafts(text), public.save_member_draft(uuid,text,jsonb,bigint,uuid), public.remove_member_draft(uuid,bigint) FROM authenticated;
COMMIT;