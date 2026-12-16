ALTER TABLE public.live_bids ENABLE TRIGGER trg_live_bids_broadcast_guard;
GRANT EXECUTE ON FUNCTION public.report_broadcast_health(uuid, text) TO authenticated;
