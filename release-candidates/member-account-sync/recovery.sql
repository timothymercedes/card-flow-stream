-- Production undo: closes the two tables to the app and keeps every saved record. The app then answers
-- "saved on this device only" again. Reverse with recovery-undo.sql.
REVOKE ALL ON public.member_synced_state, public.member_saved_items FROM authenticated;
