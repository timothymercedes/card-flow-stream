-- Payout control: which seller payment accounts pay out only when PullBid Live asks, drift monitoring, detection of
-- bank payouts PullBid Live did not request, an auditable "never sent" correction, and Owner alert reviews.
-- Requires the withdrawal concurrency repair and withdrawal execution. No policy value (release percentage, timing,
-- holds, reserves, commission) is changed, and nothing here moves money.

CREATE TABLE IF NOT EXISTS public.seller_payout_control (
  environment text NOT NULL CHECK (environment IN ('test','live')),
  provider_account_id text NOT NULL CHECK (provider_account_id ~ '^acct_[A-Za-z0-9]+$'),
  seller_id uuid,
  account_type text,
  dashboard text,
  country text,
  schedule_interval text,
  delay_days integer,
  payouts_enabled boolean NOT NULL DEFAULT false,
  owner_matches boolean NOT NULL DEFAULT false,
  provider_available_cents bigint,
  provider_pending_cents bigint,
  status text NOT NULL CHECK (status IN ('controlled','unsafe')),
  reasons text[] NOT NULL DEFAULT '{}',
  observed_at timestamptz NOT NULL DEFAULT now(),
  controlled_since timestamptz,
  source text,
  PRIMARY KEY (environment, provider_account_id)
);
CREATE INDEX IF NOT EXISTS seller_payout_control_seller_idx ON public.seller_payout_control (seller_id, environment);

CREATE TABLE IF NOT EXISTS public.seller_payout_control_events (
  id bigserial PRIMARY KEY,
  environment text NOT NULL CHECK (environment IN ('test','live')),
  provider_account_id text NOT NULL,
  seller_id uuid,
  event text NOT NULL CHECK (event IN ('observed','drift','restored','unexpected_payout','schedule_set')),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  provider_payout_id text,
  alert boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS seller_payout_control_events_payout_uniq ON public.seller_payout_control_events (environment, provider_payout_id) WHERE provider_payout_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS seller_payout_control_events_account_idx ON public.seller_payout_control_events (environment, provider_account_id, id);

CREATE TABLE IF NOT EXISTS public.withdrawal_alert_reviews (
  id bigserial PRIMARY KEY,
  source text NOT NULL CHECK (source IN ('sending','control','integrity')),
  ref text NOT NULL,
  reviewed_by uuid NOT NULL,
  note text NOT NULL CHECK (length(btrim(note)) >= 3),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source, ref)
);

GRANT SELECT ON public.seller_payout_control, public.seller_payout_control_events, public.withdrawal_alert_reviews TO authenticated;
GRANT ALL ON public.seller_payout_control, public.seller_payout_control_events, public.withdrawal_alert_reviews TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.seller_payout_control_events_id_seq, public.withdrawal_alert_reviews_id_seq TO service_role;
ALTER TABLE public.seller_payout_control ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_payout_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.withdrawal_alert_reviews ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Owner reads payout control" ON public.seller_payout_control;
CREATE POLICY "Owner reads payout control" ON public.seller_payout_control FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'owner'::app_role));
DROP POLICY IF EXISTS "Owner reads payout control history" ON public.seller_payout_control_events;
CREATE POLICY "Owner reads payout control history" ON public.seller_payout_control_events FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'owner'::app_role));
DROP POLICY IF EXISTS "Owner reads alert reviews" ON public.withdrawal_alert_reviews;
CREATE POLICY "Owner reads alert reviews" ON public.withdrawal_alert_reviews FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'owner'::app_role));

-- History and reviews are permanent.
CREATE OR REPLACE FUNCTION public.payout_control_history_guard()
 RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
BEGIN
  RAISE EXCEPTION 'Payout control history cannot be changed or removed';
END$function$;
DROP TRIGGER IF EXISTS trg_payout_control_events_guard ON public.seller_payout_control_events;
CREATE TRIGGER trg_payout_control_events_guard BEFORE UPDATE OR DELETE ON public.seller_payout_control_events FOR EACH ROW EXECUTE FUNCTION public.payout_control_history_guard();
DROP TRIGGER IF EXISTS trg_withdrawal_alert_reviews_guard ON public.withdrawal_alert_reviews;
CREATE TRIGGER trg_withdrawal_alert_reviews_guard BEFORE UPDATE OR DELETE ON public.withdrawal_alert_reviews FOR EACH ROW EXECUTE FUNCTION public.payout_control_history_guard();

-- Records what the provider reports for one seller account. The status is decided here, never by the caller:
-- an account is "controlled" only when it pays out solely on request, belongs to the seller on record and the seller
-- has no provider dashboard that can start payouts by itself.
CREATE OR REPLACE FUNCTION public.payout_control_observe(
  _environment text, _account text, _seller uuid, _type text, _dashboard text, _country text, _interval text, _delay integer,
  _payouts_enabled boolean, _owner_matches boolean, _available bigint, _pending bigint, _source text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _old public.seller_payout_control; _reasons text[] := '{}'; _status text; _event text := NULL; _alert boolean := false; _since timestamptz;
BEGIN
  IF _environment NOT IN ('test','live') OR _account IS NULL OR _account !~ '^acct_[A-Za-z0-9]+$' THEN RAISE EXCEPTION 'Invalid account observation'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('payout-control:' || _environment || ':' || _account));
  IF _interval IS DISTINCT FROM 'manual' THEN _reasons := array_append(_reasons, 'schedule_not_manual'); END IF;
  IF COALESCE(_owner_matches, false) IS NOT TRUE OR _seller IS NULL THEN _reasons := array_append(_reasons, 'owner_not_confirmed'); END IF;
  IF _dashboard = 'full' THEN _reasons := array_append(_reasons, 'seller_controls_payouts'); END IF;
  _status := CASE WHEN cardinality(_reasons) = 0 THEN 'controlled' ELSE 'unsafe' END;
  SELECT * INTO _old FROM public.seller_payout_control WHERE environment = _environment AND provider_account_id = _account;
  IF _old.provider_account_id IS NULL THEN _event := 'observed';
  ELSIF _old.status = 'controlled' AND _status = 'unsafe' THEN _event := 'drift'; _alert := true;
  ELSIF _old.status = 'unsafe' AND _status = 'controlled' THEN _event := 'restored';
  END IF;
  _since := CASE WHEN _status <> 'controlled' THEN NULL WHEN _old.status = 'controlled' THEN _old.controlled_since ELSE now() END;
  INSERT INTO public.seller_payout_control AS c (environment, provider_account_id, seller_id, account_type, dashboard, country, schedule_interval, delay_days,
      payouts_enabled, owner_matches, provider_available_cents, provider_pending_cents, status, reasons, observed_at, controlled_since, source)
  VALUES (_environment, _account, _seller, _type, _dashboard, _country, _interval, _delay, COALESCE(_payouts_enabled, false), COALESCE(_owner_matches, false),
      _available, _pending, _status, _reasons, now(), _since, left(_source, 40))
  ON CONFLICT (environment, provider_account_id) DO UPDATE SET seller_id = EXCLUDED.seller_id, account_type = EXCLUDED.account_type, dashboard = EXCLUDED.dashboard,
      country = EXCLUDED.country, schedule_interval = EXCLUDED.schedule_interval, delay_days = EXCLUDED.delay_days, payouts_enabled = EXCLUDED.payouts_enabled,
      owner_matches = EXCLUDED.owner_matches, provider_available_cents = COALESCE(EXCLUDED.provider_available_cents, c.provider_available_cents),
      provider_pending_cents = COALESCE(EXCLUDED.provider_pending_cents, c.provider_pending_cents), status = EXCLUDED.status, reasons = EXCLUDED.reasons,
      observed_at = now(), controlled_since = EXCLUDED.controlled_since, source = EXCLUDED.source;
  IF _event IS NOT NULL THEN
    INSERT INTO public.seller_payout_control_events (environment, provider_account_id, seller_id, event, details, alert)
    VALUES (_environment, _account, _seller, _event, jsonb_build_object('interval', _interval, 'previous_interval', _old.schedule_interval, 'reasons', _reasons, 'source', left(_source, 40)), _alert);
    IF _alert THEN
      INSERT INTO public.financial_integrity_alerts (severity, kind, details)
      VALUES ('critical', 'payout_control_drift', jsonb_build_object('environment', _environment, 'account', _account, 'seller_id', _seller, 'interval', _interval, 'reasons', _reasons));
    END IF;
  END IF;
  RETURN jsonb_build_object('status', _status, 'reasons', _reasons, 'event', _event);
END$function$;

-- A bank payout seen on a seller account. One that PullBid Live did not request, made after the account came under
-- control, is recorded once as an alert (automatic, instant or dashboard payouts would all show up here).
CREATE OR REPLACE FUNCTION public.payout_control_seen_payout(
  _environment text, _account text, _payout_id text, _amount_cents bigint, _automatic boolean, _method text, _status text, _created timestamptz)
 RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _c public.seller_payout_control; _n integer;
BEGIN
  IF _payout_id IS NULL OR _payout_id !~ '^po_[A-Za-z0-9]+$' THEN RAISE EXCEPTION 'Invalid payout'; END IF;
  IF EXISTS (SELECT 1 FROM public.payout_executions WHERE provider_payout_id = _payout_id AND provider_account_id = _account AND environment = _environment) THEN RETURN 'requested_by_app'; END IF;
  SELECT * INTO _c FROM public.seller_payout_control WHERE environment = _environment AND provider_account_id = _account;
  IF _c.controlled_since IS NULL OR _created IS NULL OR _created < _c.controlled_since THEN RETURN 'before_control'; END IF;
  -- A withdrawal still being sent may not have its payout recorded yet; it is matched on the next pass, not flagged.
  IF EXISTS (SELECT 1 FROM public.payout_executions WHERE provider_account_id = _account AND environment = _environment AND state = 'sending' AND provider_payout_id IS NULL AND amount_cents = _amount_cents) THEN RETURN 'being_matched'; END IF;
  INSERT INTO public.seller_payout_control_events (environment, provider_account_id, seller_id, event, details, provider_payout_id, alert)
  VALUES (_environment, _account, _c.seller_id, 'unexpected_payout',
          jsonb_build_object('amount_cents', _amount_cents, 'automatic', _automatic, 'method', _method, 'status', _status, 'created', _created), _payout_id, true)
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS _n = ROW_COUNT;
  IF _n = 0 THEN RETURN 'already_recorded'; END IF;
  INSERT INTO public.financial_integrity_alerts (severity, kind, amount_cents, details)
  VALUES ('critical', 'payout_not_requested_by_app', _amount_cents, jsonb_build_object('environment', _environment, 'account', _account, 'seller_id', _c.seller_id, 'payout', _payout_id, 'automatic', _automatic, 'method', _method));
  RETURN 'unexpected';
END$function$;

CREATE OR REPLACE FUNCTION public.payout_control_note(_environment text, _account text, _seller uuid, _event text, _details jsonb)
 RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $function$
  INSERT INTO public.seller_payout_control_events (environment, provider_account_id, seller_id, event, details) VALUES (_environment, _account, _seller, _event, COALESCE(_details, '{}'::jsonb));
$function$;

-- The gate before a new sale: the seller has an account on record here, every one of them is controlled, and the
-- last check is recent. Anything else is "no".
CREATE OR REPLACE FUNCTION public.seller_payout_controlled(_seller uuid, _environment text, _max_age interval DEFAULT interval '36 hours')
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT _seller IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.seller_payout_control c WHERE c.seller_id = _seller AND c.environment = _environment)
     AND NOT EXISTS (SELECT 1 FROM public.seller_payout_control c WHERE c.seller_id = _seller AND c.environment = _environment
                      AND (c.status <> 'controlled' OR c.observed_at < now() - _max_age));
$function$;

-- Owner correction for a withdrawal that was recorded but never sent. Needs provider evidence gathered by the server,
-- keeps the original record (snapshot in the history), moves no money, and refuses anything that has a sending record.
CREATE OR REPLACE FUNCTION public.withdrawal_record_not_sent(_id uuid, _actor uuid, _reason text, _evidence jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _row public.payout_requests; _seller uuid;
BEGIN
  IF _actor IS NULL OR NOT public.has_role(_actor, 'owner'::app_role) THEN RAISE EXCEPTION 'Only the Owner can record this correction'; END IF;
  IF _reason IS NULL OR length(btrim(_reason)) < 10 THEN RAISE EXCEPTION 'A written reason is required'; END IF;
  IF _evidence IS NULL OR (_evidence->>'checked_at') IS NULL OR (_evidence->>'provider_account') IS NULL
     OR (_evidence->>'environment') IS NULL OR (_evidence->>'payouts_found') IS DISTINCT FROM '0' OR (_evidence->>'transfers_found') IS DISTINCT FROM '0' THEN
    RAISE EXCEPTION 'Provider evidence that nothing was sent is required';
  END IF;
  IF (_evidence->>'checked_at')::timestamptz < now() - interval '15 minutes' THEN RAISE EXCEPTION 'The provider evidence is too old; check again'; END IF;
  SELECT user_id INTO _seller FROM public.payout_requests WHERE id = _id;
  IF _seller IS NULL THEN RAISE EXCEPTION 'Withdrawal not found'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('payout:' || _seller::text));
  SELECT * INTO _row FROM public.payout_requests WHERE id = _id FOR UPDATE;
  IF _row.status::text = 'failed' AND EXISTS (SELECT 1 FROM public.payout_execution_events WHERE payout_request_id = _id AND event = 'recorded_not_sent') THEN
    RETURN jsonb_build_object('outcome', 'already_recorded');
  END IF;
  IF _row.status::text NOT IN ('requested','processing') THEN RAISE EXCEPTION 'A % withdrawal cannot be recorded as not sent', _row.status; END IF;
  IF _row.stripe_transfer_id IS NOT NULL THEN RAISE EXCEPTION 'This withdrawal has a provider reference; it must be confirmed with the provider'; END IF;
  IF EXISTS (SELECT 1 FROM public.payout_executions WHERE payout_request_id = _id) THEN RAISE EXCEPTION 'This withdrawal has a sending record; it must be confirmed with the provider'; END IF;
  INSERT INTO public.payout_execution_events (payout_request_id, seller_id, event, from_state, to_state, details)
  VALUES (_id, _seller, 'recorded_not_sent', _row.status::text, 'failed',
          jsonb_build_object('actor', _actor, 'reason', btrim(_reason), 'evidence', _evidence, 'original_record', to_jsonb(_row), 'money_moved', false));
  PERFORM public.fail_payout(_id, 'Not sent: ' || left(btrim(_reason), 200));
  RETURN jsonb_build_object('outcome', 'recorded', 'amount_cents', _row.amount_cents);
END$function$;

CREATE OR REPLACE FUNCTION public.withdrawal_alert_review(_actor uuid, _source text, _ref text, _note text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF _actor IS NULL OR NOT public.has_role(_actor, 'owner'::app_role) THEN RAISE EXCEPTION 'Only the Owner can review these alerts'; END IF;
  INSERT INTO public.withdrawal_alert_reviews (source, ref, reviewed_by, note) VALUES (_source, _ref, _actor, btrim(_note)) ON CONFLICT (source, ref) DO NOTHING;
  RETURN jsonb_build_object('outcome', 'reviewed');
END$function$;

REVOKE ALL ON FUNCTION public.payout_control_observe(text,text,uuid,text,text,text,text,integer,boolean,boolean,bigint,bigint,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.payout_control_seen_payout(text,text,text,bigint,boolean,text,text,timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.payout_control_note(text,text,uuid,text,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.seller_payout_controlled(uuid,text,interval) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.withdrawal_record_not_sent(uuid,uuid,text,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.withdrawal_alert_review(uuid,text,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.payout_control_history_guard() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.payout_control_observe(text,text,uuid,text,text,text,text,integer,boolean,boolean,bigint,bigint,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.payout_control_seen_payout(text,text,text,bigint,boolean,text,text,timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.payout_control_note(text,text,uuid,text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.seller_payout_controlled(uuid,text,interval) TO service_role;
GRANT EXECUTE ON FUNCTION public.withdrawal_record_not_sent(uuid,uuid,text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.withdrawal_alert_review(uuid,text,text,text) TO service_role;
