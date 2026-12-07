-- Removes only what schema.sql added. This discards recorded reposts and share counts: run only with owner approval.
DROP TABLE IF EXISTS public.post_share_events, public.post_reposts;
