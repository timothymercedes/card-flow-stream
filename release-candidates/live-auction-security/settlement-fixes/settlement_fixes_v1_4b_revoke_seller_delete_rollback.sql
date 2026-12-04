-- Rollback of v1.4b: restores the signed-in role's table-level DELETE (row rules still decide).
BEGIN;
GRANT DELETE ON public.live_streams TO authenticated;
COMMIT;
