-- Production switch-off. Keeps every record, including locks already released and their history. Stops new releases.
REVOKE EXECUTE ON FUNCTION public.staff_release_payout_lock(uuid, text) FROM authenticated;
