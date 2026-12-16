-- Switch-off that keeps every record. New deactivations stop; members who are deactivated can still come back
-- (account_reactivate stays), their hidden items stay hidden until they do, and both tables keep every row.
REVOKE EXECUTE ON FUNCTION public.account_deactivate(uuid, text) FROM service_role;
DROP POLICY IF EXISTS "Deactivated accounts are hidden" ON public.posts;
DROP POLICY IF EXISTS "Deactivated accounts are hidden" ON public.stories;
DROP POLICY IF EXISTS "Deactivated accounts are hidden from visitors" ON public.posts;
DROP POLICY IF EXISTS "Deactivated accounts are hidden from visitors" ON public.stories;
\ir live-functions.sql
