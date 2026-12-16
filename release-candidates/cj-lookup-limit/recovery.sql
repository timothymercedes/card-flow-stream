-- Switches the limit off without deleting any record: staff lose the counting step, and the app treats a
-- missing step as "no limit" (the Owner/Admin and staff-code checks stay). Undo by re-running schema.sql.
REVOKE EXECUTE ON FUNCTION public.cj_lookup_take() FROM authenticated;
DROP FUNCTION IF EXISTS public.cj_lookup_take();
