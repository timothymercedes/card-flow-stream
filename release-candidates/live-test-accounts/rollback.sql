-- Rehearsal only (removes the tables). In production use recovery.sql.
DROP FUNCTION IF EXISTS public.live_test_account_set(text, boolean);
DROP FUNCTION IF EXISTS public.live_test_accounts_list();
DROP FUNCTION IF EXISTS public.live_test_actor_role();
DROP TABLE IF EXISTS public.live_test_account_events;
DROP TABLE IF EXISTS public.live_test_accounts;
DROP FUNCTION IF EXISTS public.live_test_events_immutable();
