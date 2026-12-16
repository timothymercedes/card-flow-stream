
-- A check with the provider paused a withdrawal before anything was claimed (wrong owner, automatic payout schedule,
-- no bank destination, provider balance not there yet). Nothing moves; recorded at most once a day per reason.
CREATE OR REPLACE FUNCTION public.withdrawal_note_hold(_id uuid, _seller uuid, _reason text, _alert boolean)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.payout_requests WHERE id = _id AND user_id = _seller) THEN RAISE EXCEPTION 'Withdrawal not found'; END IF;
  IF EXISTS (SELECT 1 FROM public.payout_execution_events e WHERE e.payout_request_id = _id AND e.event = 'held' AND e.details->>'reason' = _reason AND e.created_at > now() - interval '1 day') THEN RETURN; END IF;
  PERFORM public.withdrawal_log(_id, _seller, 'held', NULL, NULL, jsonb_build_object('reason', left(_reason, 80)), COALESCE(_alert, false));
END$function$;
REVOKE ALL ON FUNCTION public.withdrawal_note_hold(uuid, uuid, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.withdrawal_note_hold(uuid, uuid, text, boolean) TO service_role;
