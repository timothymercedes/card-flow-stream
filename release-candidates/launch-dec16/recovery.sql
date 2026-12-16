-- Production switch-off: bids are accepted again whatever the broadcast state, and nothing is deleted.
ALTER TABLE public.live_bids DISABLE TRIGGER trg_live_bids_broadcast_guard;
REVOKE EXECUTE ON FUNCTION public.report_broadcast_health(uuid, text) FROM authenticated;
