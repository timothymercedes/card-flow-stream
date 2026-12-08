-- Entry 1 follow-up: the database's default privileges granted more than schema.sql asked for on the two new
-- tables. Bring them to the rehearsed state. Nothing else is touched.
REVOKE ALL ON public.member_synced_state, public.member_saved_items FROM anon, PUBLIC;
REVOKE ALL ON public.member_saved_items FROM authenticated;
GRANT SELECT, INSERT, DELETE ON public.member_saved_items TO authenticated;
REVOKE ALL ON public.member_synced_state FROM authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.member_synced_state TO authenticated;