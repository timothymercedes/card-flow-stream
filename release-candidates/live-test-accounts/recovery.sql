-- Switch-off that keeps every record: the two entry points go, the list and its history stay.
-- The app then finds no manageable list and treats controlled testing as closed.
DROP FUNCTION IF EXISTS public.live_test_account_set(text, boolean);
DROP FUNCTION IF EXISTS public.live_test_accounts_list();
