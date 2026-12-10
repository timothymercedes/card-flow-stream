-- Stop new claims and settings changes; existing shows, countdown end times and history are preserved.
REVOKE EXECUTE ON FUNCTION public.claim_free_live_show_boost(uuid) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.owner_set_live_show_boost_settings(integer, integer) FROM authenticated;
