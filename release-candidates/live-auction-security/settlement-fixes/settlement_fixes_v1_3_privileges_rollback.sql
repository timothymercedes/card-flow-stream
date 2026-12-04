-- ROLLBACK for settlement_fixes_v1_3_privileges.sql — restores exactly the grants
-- observed on the shared database on Dec 4 2026. No row or other object is touched.
BEGIN;
GRANT TRUNCATE ON public.live_streams, public.live_bids TO anon, authenticated;
GRANT DELETE ON public.live_streams TO anon;
GRANT INSERT, UPDATE, DELETE ON public.live_bids TO anon;
COMMIT;
