-- Switch Following Stores off without removing any record (ratings, activity, alert choices and posts are all kept).
ALTER TABLE public.store_appearance DISABLE TRIGGER store_design_announce;
ALTER TABLE public.listings DISABLE TRIGGER store_listing_events;
REVOKE EXECUTE ON FUNCTION public.following_stores_feed(text,integer), public.following_stores_unread(), public.rate_store_layout(uuid,integer) FROM authenticated;
-- Undo: ENABLE the two triggers and GRANT EXECUTE on the three functions to authenticated again.
-- Keep store_design_version (design numbering) and set_follow_alert (alert switches) on: nothing else saves those.
