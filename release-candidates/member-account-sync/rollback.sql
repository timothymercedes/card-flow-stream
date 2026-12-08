-- REHEARSAL ONLY. Once members have saved anything, do not drop: use recovery.sql, which keeps every record.
DROP TABLE IF EXISTS public.member_saved_items;
DROP FUNCTION IF EXISTS public.member_saved_items_limit();
DROP TABLE IF EXISTS public.member_synced_state;
