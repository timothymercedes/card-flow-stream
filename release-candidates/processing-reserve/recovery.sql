-- Production switch-off: closes every entry point and keeps every line of the permanent history.
REVOKE EXECUTE ON FUNCTION public.processing_reserve_record(text, text, bigint, text, uuid, text, text, text, timestamptz, text) FROM service_role;
REVOKE EXECUTE ON FUNCTION public.owner_processing_reserve_fund(text, bigint, text, uuid), public.owner_processing_reserve_adjust(text, bigint, text, uuid) FROM authenticated;
