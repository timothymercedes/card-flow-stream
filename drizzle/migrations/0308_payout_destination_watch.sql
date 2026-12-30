ALTER TABLE public.seller_payout_control
  ADD COLUMN IF NOT EXISTS destination_ref text,
  ADD COLUMN IF NOT EXISTS destination_changed_at timestamptz;

ALTER TABLE public.seller_payout_control_events DROP CONSTRAINT IF EXISTS seller_payout_control_events_event_check;
ALTER TABLE public.seller_payout_control_events ADD CONSTRAINT seller_payout_control_events_event_check
  CHECK (event = ANY (ARRAY['observed'::text, 'drift'::text, 'restored'::text, 'unexpected_payout'::text, 'schedule_set'::text, 'destination_changed'::text]));

CREATE OR REPLACE FUNCTION public.payout_destination_observe(_environment text, _account text, _seller uuid, _ref text, _source text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _old public.seller_payout_control; _event bigint; _new text := NULLIF(left(COALESCE(_ref, ''), 80), '');
BEGIN
  IF _environment NOT IN ('test','live') OR _account IS NULL OR _account !~ '^acct_[A-Za-z0-9]+$' THEN RAISE EXCEPTION 'Invalid destination observation'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('payout-control:' || _environment || ':' || _account));
  SELECT * INTO _old FROM public.seller_payout_control WHERE environment = _environment AND provider_account_id = _account;
  IF _old.provider_account_id IS NULL THEN RETURN jsonb_build_object('changed', false, 'recorded', false); END IF;
  -- First sighting: remember it, tell nobody (nothing changed).
  IF _old.destination_ref IS NULL THEN
    IF _new IS NOT NULL THEN UPDATE public.seller_payout_control SET destination_ref = _new WHERE environment = _environment AND provider_account_id = _account; END IF;
    RETURN jsonb_build_object('changed', false, 'recorded', _new IS NOT NULL);
  END IF;
  IF _old.destination_ref IS NOT DISTINCT FROM COALESCE(_new, 'none') OR _old.destination_ref = _new THEN RETURN jsonb_build_object('changed', false, 'recorded', true); END IF;
  UPDATE public.seller_payout_control SET destination_ref = COALESCE(_new, 'none'), destination_changed_at = now() WHERE environment = _environment AND provider_account_id = _account;
  INSERT INTO public.seller_payout_control_events (environment, provider_account_id, seller_id, event, details, alert)
  VALUES (_environment, _account, COALESCE(_seller, _old.seller_id), 'destination_changed', jsonb_build_object('removed', _new IS NULL, 'source', left(COALESCE(_source, ''), 40)), false)
  RETURNING id INTO _event;
  RETURN jsonb_build_object('changed', true, 'recorded', true, 'event_id', _event, 'removed', _new IS NULL, 'seller_id', COALESCE(_seller, _old.seller_id));
END$function$;

REVOKE ALL ON FUNCTION public.payout_destination_observe(text, text, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.payout_destination_observe(text, text, uuid, text, text) TO service_role;