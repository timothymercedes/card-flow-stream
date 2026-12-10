-- Recovery: turn the feature off without deleting any record. The table and its rows stay.
REVOKE ALL ON FUNCTION public.register_pickup_order(uuid), public.pickup_handoff_status(uuid, uuid[]), public.confirm_pickup_handoff(uuid, uuid, text) FROM PUBLIC, anon, authenticated, service_role;
