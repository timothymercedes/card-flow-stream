-- Correction to payout_control_observe: reasons are appended as array elements (the first version failed on its first unsafe account).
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
