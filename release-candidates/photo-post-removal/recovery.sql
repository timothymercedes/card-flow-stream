-- Switch-off that keeps every record: the delete step is removed, so the app goes back to
-- "a post with photos can only be hidden", and every staff copy already saved stays in its table.
DROP FUNCTION IF EXISTS public.remove_personal_post(uuid, uuid, jsonb);
