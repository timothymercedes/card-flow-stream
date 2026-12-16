-- Seller withdrawal execution: a durable record of every bank payout PullBid Live asks the payment provider to make.
-- Requires the withdrawal concurrency repair (per-seller lock, claim, complete, fail, reverse).
-- A withdrawal is "completed" only after the provider confirms the bank payout as paid; a request, a claim or an
-- accepted payout never completes it. No policy value (release percentage, timing, holds, reserves) is changed.

COMMENT ON COLUMN public.payout_requests.stripe_transfer_id IS 'Provider reference that completed this withdrawal. With destination charges this is the bank payout id (po_), never a platform transfer.';

CREATE TABLE IF NOT EXISTS public.payout_executions (
  payout_request_id uuid PRIMARY KEY REFERENCES public.payout_requests(id),
  seller_id uuid NOT NULL,
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  currency text NOT NULL CHECK (currency = lower(currency) AND length(currency) = 3),
  environment text NOT NULL CHECK (environment IN ('test','live')),
  provider_account_id text NOT NULL CHECK (provider_account_id ~ '^acct_[A-Za-z0-9]+$'),
  destination_id text NOT NULL,
  destination_last4 text,
  idempotency_key text NOT NULL UNIQUE,
  state text NOT NULL CHECK (state IN ('sending','submitted','paid','failed','returned','needs_review')),
  provider_payout_id text UNIQUE,
  provider_status text,
  attempts integer NOT NULL DEFAULT 0,
  lease_owner text,
  lease_until timestamptz,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  started_at timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz,
  paid_at timestamptz,
  failed_at timestamptz,
  returned_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payout_executions_open_idx ON public.payout_executions (state, next_attempt_at) WHERE state IN ('sending','submitted','needs_review');
CREATE INDEX IF NOT EXISTS payout_executions_seller_idx ON public.payout_executions (seller_id);

CREATE TABLE IF NOT EXISTS public.payout_execution_events (
  id bigserial PRIMARY KEY,
  payout_request_id uuid REFERENCES public.payout_requests(id),
  seller_id uuid,
  event text NOT NULL,
  from_state text,
  to_state text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  provider_event_id text,
  alert boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS payout_execution_events_provider_event_uniq ON public.payout_execution_events (provider_event_id) WHERE provider_event_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS payout_execution_events_request_idx ON public.payout_execution_events (payout_request_id, id);
CREATE INDEX IF NOT EXISTS payout_execution_events_alert_idx ON public.payout_execution_events (created_at) WHERE alert;

GRANT SELECT ON public.payout_executions TO authenticated;
GRANT SELECT ON public.payout_execution_events TO authenticated;
GRANT ALL ON public.payout_executions, public.payout_execution_events TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.payout_execution_events_id_seq TO service_role;
ALTER TABLE public.payout_executions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payout_execution_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Sellers read their own withdrawal sending" ON public.payout_executions;
CREATE POLICY "Sellers read their own withdrawal sending" ON public.payout_executions FOR SELECT TO authenticated
  USING (seller_id = auth.uid() OR public.has_role(auth.uid(), 'owner'::app_role) OR public.has_role(auth.uid(), 'admin'::app_role));
DROP POLICY IF EXISTS "Owner and admins read withdrawal history" ON public.payout_execution_events;
CREATE POLICY "Owner and admins read withdrawal history" ON public.payout_execution_events FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'owner'::app_role) OR public.has_role(auth.uid(), 'admin'::app_role));

-- History is permanent.
CREATE OR REPLACE FUNCTION public.payout_execution_events_permanent() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
BEGIN RAISE EXCEPTION 'Withdrawal history cannot be changed or removed'; END$function$;
DROP TRIGGER IF EXISTS trg_payout_execution_events_permanent ON public.payout_execution_events;
CREATE TRIGGER trg_payout_execution_events_permanent BEFORE UPDATE OR DELETE ON public.payout_execution_events FOR EACH ROW EXECUTE FUNCTION public.payout_execution_events_permanent();

-- What was decided before the provider was asked never changes; only legal steps forward are allowed.
CREATE OR REPLACE FUNCTION public.payout_executions_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'A withdrawal sending record cannot be removed'; END IF;
  IF NEW.payout_request_id IS DISTINCT FROM OLD.payout_request_id OR NEW.seller_id IS DISTINCT FROM OLD.seller_id
     OR NEW.amount_cents IS DISTINCT FROM OLD.amount_cents OR NEW.currency IS DISTINCT FROM OLD.currency
     OR NEW.environment IS DISTINCT FROM OLD.environment OR NEW.provider_account_id IS DISTINCT FROM OLD.provider_account_id
     OR NEW.destination_id IS DISTINCT FROM OLD.destination_id OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
     OR NEW.started_at IS DISTINCT FROM OLD.started_at THEN
    RAISE EXCEPTION 'The seller, amount, account, destination and retry key of a withdrawal being sent cannot be changed';
  END IF;
  IF OLD.provider_payout_id IS NOT NULL AND NEW.provider_payout_id IS DISTINCT FROM OLD.provider_payout_id THEN
    RAISE EXCEPTION 'The bank payout of a withdrawal cannot be changed';
  END IF;
  IF NEW.state IS DISTINCT FROM OLD.state THEN
    IF OLD.state = 'sending' AND NEW.state IN ('submitted','failed','needs_review') THEN NULL;
    ELSIF OLD.state = 'submitted' AND NEW.state IN ('paid','failed','needs_review') THEN NULL;
    ELSIF OLD.state = 'paid' AND NEW.state IN ('returned','needs_review') THEN NULL;
    ELSIF OLD.state = 'failed' AND NEW.state = 'needs_review' THEN NULL;
    ELSIF OLD.state = 'needs_review' AND NEW.state IN ('submitted','paid','failed','returned') THEN NULL;
    ELSE RAISE EXCEPTION 'A % withdrawal sending record cannot become %', OLD.state, NEW.state;
    END IF;
  END IF;
  IF NEW.state IN ('submitted','paid','returned') AND NEW.provider_payout_id IS NULL THEN
    RAISE EXCEPTION 'A % withdrawal needs its bank payout', NEW.state;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END$function$;
DROP TRIGGER IF EXISTS trg_payout_executions_guard ON public.payout_executions;
CREATE TRIGGER trg_payout_executions_guard BEFORE UPDATE OR DELETE ON public.payout_executions FOR EACH ROW EXECUTE FUNCTION public.payout_executions_guard();

CREATE OR REPLACE FUNCTION public.withdrawal_log(_id uuid, _seller uuid, _event text, _from text, _to text, _details jsonb, _alert boolean)
 RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $function$
  INSERT INTO public.payout_execution_events (payout_request_id, seller_id, event, from_state, to_state, details, alert)
  VALUES (_id, _seller, _event, _from, _to, COALESCE(_details, '{}'::jsonb), COALESCE(_alert, false));
$function$;

-- A notice to the seller must never stop a money step.
CREATE OR REPLACE FUNCTION public.withdrawal_tell_seller(_seller uuid, _body text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  BEGIN PERFORM public.notify_user(_user_id => _seller, _type => 'payment', _category => 'seller', _body => _body, _link => '/store');
  EXCEPTION WHEN OTHERS THEN NULL; END;
END$function$;

-- Step 1 (before the provider is asked): one database step claims the withdrawal, rechecks every hold and the
-- balance, and writes down exactly what will be sent and the retry key. Returns what the sender must do:
--   send      - ask the provider now (reconcile_first = true when an earlier attempt may have reached it)
--   held      - nothing moves; the withdrawal stays reserved and is looked at again later
--   rejected  - the withdrawal was failed and its reservation released
--   skip      - someone else is sending it, it is not due, or it is already past this step
CREATE OR REPLACE FUNCTION public.withdrawal_begin(_id uuid, _environment text, _account text, _destination text, _last4 text, _currency text, _worker text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _req public.payout_requests; _ex public.payout_executions; _linked text; _ok boolean; _available bigint; _others bigint; _n int; _why text;
BEGIN
  IF _environment NOT IN ('test','live') THEN RAISE EXCEPTION 'Unknown payment environment'; END IF;
  IF _worker IS NULL OR length(_worker) < 4 THEN RAISE EXCEPTION 'A sender name is required'; END IF;
  SELECT * INTO _req FROM public.payout_requests WHERE id = _id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Withdrawal not found'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('payout:' || _req.user_id::text));
  SELECT * INTO _req FROM public.payout_requests WHERE id = _id FOR UPDATE;
  SELECT * INTO _ex FROM public.payout_executions WHERE payout_request_id = _id FOR UPDATE;

  IF FOUND THEN
    IF _ex.state <> 'sending' THEN RETURN jsonb_build_object('outcome','skip','reason','state:' || _ex.state); END IF;
    IF _ex.lease_until IS NOT NULL AND _ex.lease_until > now() AND _ex.lease_owner IS DISTINCT FROM _worker THEN
      RETURN jsonb_build_object('outcome','skip','reason','being_sent');
    END IF;
    IF _ex.next_attempt_at > now() THEN RETURN jsonb_build_object('outcome','skip','reason','not_due'); END IF;
    IF _ex.environment <> _environment OR _ex.provider_account_id <> _account OR _ex.destination_id <> _destination OR _ex.currency <> lower(_currency) THEN
      UPDATE public.payout_executions SET state = 'needs_review', last_error = 'The seller account or bank destination changed while this withdrawal was being sent', lease_owner = NULL, lease_until = NULL WHERE payout_request_id = _id;
      PERFORM public.withdrawal_log(_id, _req.user_id, 'destination_changed', 'sending', 'needs_review', jsonb_build_object('attempts', _ex.attempts), true);
      RETURN jsonb_build_object('outcome','skip','reason','needs_review');
    END IF;
    IF _ex.started_at < now() - interval '23 hours' THEN
      UPDATE public.payout_executions SET state = 'needs_review', last_error = 'No confirmed answer from the provider within the retry-key window', lease_owner = NULL, lease_until = NULL WHERE payout_request_id = _id;
      PERFORM public.withdrawal_log(_id, _req.user_id, 'retry_window_ended', 'sending', 'needs_review', jsonb_build_object('attempts', _ex.attempts), true);
      RETURN jsonb_build_object('outcome','skip','reason','needs_review');
    END IF;
    UPDATE public.payout_executions SET attempts = attempts + 1, lease_owner = _worker, lease_until = now() + interval '2 minutes'
     WHERE payout_request_id = _id RETURNING * INTO _ex;
    PERFORM public.withdrawal_log(_id, _req.user_id, 'attempt', 'sending', 'sending', jsonb_build_object('attempt', _ex.attempts, 'worker', _worker), false);
    RETURN jsonb_build_object('outcome','send','reconcile_first', true, 'idempotency_key', _ex.idempotency_key, 'amount_cents', _ex.amount_cents,
      'currency', _ex.currency, 'account', _ex.provider_account_id, 'destination', _ex.destination_id, 'started_at', _ex.started_at, 'attempt', _ex.attempts, 'seller_id', _ex.seller_id);
  END IF;

  IF _req.status::text <> 'requested' THEN RETURN jsonb_build_object('outcome','skip','reason','status:' || _req.status::text); END IF;

  -- The account must be the one on record for this seller in this environment, and able to pay out.
  IF _environment = 'live' THEN
    SELECT stripe_account_id, COALESCE(payouts_enabled, false) INTO _linked, _ok FROM public.stripe_accounts WHERE seller_id = _req.user_id;
  ELSE
    SELECT stripe_account_id, COALESCE(payouts_enabled, false) INTO _linked, _ok FROM public.stripe_test_accounts WHERE seller_id = _req.user_id;
  END IF;
  IF _linked IS NULL OR _linked <> _account THEN RAISE EXCEPTION 'The payout account is not the one on record for this seller'; END IF;
  IF _destination IS NULL OR _destination !~ '^(ba|card)_[A-Za-z0-9]+$' THEN RAISE EXCEPTION 'A verified bank destination is required'; END IF;
  IF lower(_currency) <> 'usd' THEN RAISE EXCEPTION 'Withdrawals are sent in US dollars only'; END IF;

  -- Holds pause the withdrawal; it stays reserved and nothing is sent.
  _why := NULL;
  IF NOT _ok THEN _why := 'payouts_not_enabled'; END IF;
  SELECT count(*) INTO _n FROM public.account_holds WHERE user_id = _req.user_id AND status = 'active';
  IF _n > 0 THEN _why := 'account_hold'; END IF;
  IF EXISTS (SELECT 1 FROM public.seller_trust WHERE user_id = _req.user_id AND frozen) THEN _why := 'earnings_frozen'; END IF;
  SELECT count(*) INTO _n FROM public.orders WHERE seller_id = _req.user_id AND shipping_status = 'label_created' AND first_scan_at IS NULL AND label_purchased_at < now() - interval '5 days';
  IF _n > 0 THEN _why := 'unscanned_labels'; END IF;
  IF _why IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.payout_execution_events e WHERE e.payout_request_id = _id AND e.event = 'held' AND e.details->>'reason' = _why AND e.created_at > now() - interval '1 day') THEN
      PERFORM public.withdrawal_log(_id, _req.user_id, 'held', NULL, NULL, jsonb_build_object('reason', _why), _why <> 'payouts_not_enabled');
    END IF;
    RETURN jsonb_build_object('outcome','held','reason', _why);
  END IF;

  -- Still covered by released earnings, after every other withdrawal in progress? (A refund or a new hold may have arrived.)
  SELECT COALESCE(available_cents, 0) INTO _available FROM public.v_seller_available_balance WHERE seller_id = _req.user_id;
  SELECT COALESCE(sum(amount_cents), 0) INTO _others FROM public.payout_requests WHERE user_id = _req.user_id AND status IN ('requested','processing') AND id <> _id;
  IF _req.amount_cents > COALESCE(_available, 0) - _others THEN
    PERFORM public.fail_payout(_id, 'No longer covered by released earnings when it was about to be sent');
    PERFORM public.withdrawal_log(_id, _req.user_id, 'rejected', NULL, NULL, jsonb_build_object('reason','not_covered','available_cents', COALESCE(_available,0), 'other_in_progress_cents', _others), true);
    PERFORM public.withdrawal_tell_seller(_req.user_id, 'Your withdrawal was not sent because the earnings behind it are no longer available. Nothing left your balance.');
    RETURN jsonb_build_object('outcome','rejected','reason','not_covered');
  END IF;

  UPDATE public.payout_requests SET status = 'processing', updated_at = now() WHERE id = _id AND status = 'requested';
  INSERT INTO public.payout_executions (payout_request_id, seller_id, amount_cents, currency, environment, provider_account_id, destination_id, destination_last4,
      idempotency_key, state, attempts, lease_owner, lease_until)
  VALUES (_id, _req.user_id, _req.amount_cents, lower(_currency), _environment, _account, _destination, _last4,
      'withdrawal:' || _environment || ':' || _id::text, 'sending', 1, _worker, now() + interval '2 minutes')
  RETURNING * INTO _ex;
  PERFORM public.withdrawal_log(_id, _req.user_id, 'claimed', NULL, 'sending', jsonb_build_object('worker', _worker, 'amount_cents', _ex.amount_cents, 'destination_last4', _last4), false);
  RETURN jsonb_build_object('outcome','send','reconcile_first', false, 'idempotency_key', _ex.idempotency_key, 'amount_cents', _ex.amount_cents,
    'currency', _ex.currency, 'account', _ex.provider_account_id, 'destination', _ex.destination_id, 'started_at', _ex.started_at, 'attempt', 1, 'seller_id', _ex.seller_id);
END$function$;

-- The provider did not give a clear answer (timeout, outage). Nothing is decided; the next attempt first looks for the payout.
CREATE OR REPLACE FUNCTION public.withdrawal_uncertain(_id uuid, _error text, _worker text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _ex public.payout_executions;
BEGIN
  SELECT * INTO _ex FROM public.payout_executions WHERE payout_request_id = _id FOR UPDATE;
  IF NOT FOUND OR _ex.state <> 'sending' THEN RETURN; END IF;
  UPDATE public.payout_executions SET lease_owner = NULL, lease_until = NULL, last_error = left(_error, 300),
     next_attempt_at = now() + LEAST(interval '60 minutes', interval '1 minute' * power(2, LEAST(_ex.attempts, 6))::int)
   WHERE payout_request_id = _id;
  PERFORM public.withdrawal_log(_id, _ex.seller_id, 'uncertain', 'sending', 'sending', jsonb_build_object('error', left(_error, 300), 'attempt', _ex.attempts, 'worker', _worker), _ex.attempts >= 3);
END$function$;

-- The provider clearly refused before any payout existed (for example not enough funds in the seller's provider balance).
CREATE OR REPLACE FUNCTION public.withdrawal_refused(_id uuid, _reason text, _worker text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _ex public.payout_executions;
BEGIN
  SELECT * INTO _ex FROM public.payout_executions WHERE payout_request_id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This withdrawal is not being sent'; END IF;
  IF _ex.state = 'failed' THEN RETURN; END IF;
  IF _ex.state <> 'sending' OR _ex.provider_payout_id IS NOT NULL THEN RAISE EXCEPTION 'A % withdrawal cannot be refused', _ex.state; END IF;
  PERFORM public.fail_payout(_id, left('Not sent: ' || _reason, 300));
  UPDATE public.payout_executions SET state = 'failed', failed_at = now(), last_error = left(_reason, 300), lease_owner = NULL, lease_until = NULL WHERE payout_request_id = _id;
  PERFORM public.withdrawal_log(_id, _ex.seller_id, 'refused', 'sending', 'failed', jsonb_build_object('reason', left(_reason, 300), 'worker', _worker), true);
  PERFORM public.withdrawal_tell_seller(_ex.seller_id, 'Your withdrawal could not be sent and was cancelled. The amount is back in your available balance.');
END$function$;

-- The one step that applies what the provider says about a bank payout. Used after the payout is accepted, by signed
-- provider notices, and by reconciliation. It is given the payout as read from the provider, never a notice's own copy.
-- Safe to repeat and safe in any order: the outcome depends only on the provider's current status.
CREATE OR REPLACE FUNCTION public.withdrawal_apply_provider_state(_id uuid, _payout_id text, _status text, _amount_cents integer, _currency text,
    _account text, _livemode boolean, _event_id text, _failure text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _ex public.payout_executions; _seller uuid; _from text; _err text;
BEGIN
  IF _payout_id IS NULL OR _payout_id !~ '^po_[A-Za-z0-9]+$' THEN RAISE EXCEPTION 'A bank payout reference is required'; END IF;
  SELECT seller_id INTO _seller FROM public.payout_executions WHERE payout_request_id = _id;
  IF _seller IS NULL THEN RAISE EXCEPTION 'This withdrawal is not being sent'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('payout:' || _seller::text));
  SELECT * INTO _ex FROM public.payout_executions WHERE payout_request_id = _id FOR UPDATE;
  _from := _ex.state;

  -- A notice is applied once.
  IF _event_id IS NOT NULL THEN
    BEGIN
      INSERT INTO public.payout_execution_events (payout_request_id, seller_id, event, from_state, details, provider_event_id)
      VALUES (_id, _seller, 'provider_notice', _from, jsonb_build_object('status', _status), _event_id);
    EXCEPTION WHEN unique_violation THEN RETURN jsonb_build_object('outcome','duplicate','state', _ex.state);
    END;
  END IF;

  -- The payout must be this withdrawal's: same account, environment, amount and currency, and never a second payout.
  IF _ex.provider_account_id <> _account OR (_ex.environment = 'live') <> COALESCE(_livemode, NOT (_ex.environment = 'live'))
     OR _ex.amount_cents <> _amount_cents OR _ex.currency <> lower(_currency)
     OR (_ex.provider_payout_id IS NOT NULL AND _ex.provider_payout_id <> _payout_id) THEN
    PERFORM public.withdrawal_log(_id, _seller, 'mismatch', _from, _from, jsonb_build_object('payout', right(_payout_id, 6), 'status', _status, 'amount_cents', _amount_cents, 'currency', _currency), true);
    RETURN jsonb_build_object('outcome','mismatch','state', _ex.state);
  END IF;
  IF _ex.state = 'returned' THEN RETURN jsonb_build_object('outcome','unchanged','state','returned'); END IF;

  IF _status IN ('pending','in_transit') THEN
    IF _ex.state = 'sending' THEN
      UPDATE public.payout_executions SET state = 'submitted', provider_payout_id = _payout_id, provider_status = _status, submitted_at = now(), lease_owner = NULL, lease_until = NULL, last_error = NULL WHERE payout_request_id = _id;
      PERFORM public.withdrawal_log(_id, _seller, 'submitted', 'sending', 'submitted', jsonb_build_object('payout', right(_payout_id, 6), 'status', _status), false);
      RETURN jsonb_build_object('outcome','submitted','state','submitted');
    END IF;
    IF _ex.state = 'submitted' THEN UPDATE public.payout_executions SET provider_status = _status WHERE payout_request_id = _id AND provider_status IS DISTINCT FROM _status; END IF;
    RETURN jsonb_build_object('outcome','unchanged','state', _ex.state);
  END IF;

  IF _status = 'paid' THEN
    IF _ex.state = 'paid' THEN RETURN jsonb_build_object('outcome','unchanged','state','paid'); END IF;
    IF _ex.state = 'failed' THEN
      UPDATE public.payout_executions SET state = 'needs_review', provider_status = 'paid', last_error = 'The provider reports this payout as paid after the withdrawal was failed' WHERE payout_request_id = _id;
      PERFORM public.withdrawal_log(_id, _seller, 'paid_after_failure', 'failed', 'needs_review', jsonb_build_object('payout', right(_payout_id, 6)), true);
      RETURN jsonb_build_object('outcome','needs_review','state','needs_review');
    END IF;
    IF _ex.state = 'sending' THEN
      UPDATE public.payout_executions SET state = 'submitted', provider_payout_id = _payout_id, provider_status = _status, submitted_at = now(), lease_owner = NULL, lease_until = NULL, last_error = NULL WHERE payout_request_id = _id;
      PERFORM public.withdrawal_log(_id, _seller, 'submitted', 'sending', 'submitted', jsonb_build_object('payout', right(_payout_id, 6), 'status', _status), false);
    END IF;
    -- The bank payout is confirmed: take the amount from the seller's orders and complete the withdrawal in this same step.
    BEGIN
      PERFORM public.complete_payout(_id, _payout_id);
    EXCEPTION WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS _err = MESSAGE_TEXT;
      UPDATE public.payout_executions SET state = 'needs_review', provider_status = 'paid', last_error = left('Paid by the bank, but the earnings record could not be completed: ' || _err, 300) WHERE payout_request_id = _id;
      PERFORM public.withdrawal_log(_id, _seller, 'paid_not_recorded', _from, 'needs_review', jsonb_build_object('payout', right(_payout_id, 6), 'error', left(_err, 300)), true);
      RETURN jsonb_build_object('outcome','needs_review','state','needs_review');
    END;
    UPDATE public.payout_executions SET state = 'paid', provider_status = 'paid', paid_at = now(), last_error = NULL WHERE payout_request_id = _id;
    PERFORM public.withdrawal_log(_id, _seller, 'paid', _from, 'paid', jsonb_build_object('payout', right(_payout_id, 6)), false);
    PERFORM public.withdrawal_tell_seller(_seller, 'Your withdrawal was paid to your bank.');
    RETURN jsonb_build_object('outcome','paid','state','paid');
  END IF;

  IF _status IN ('failed','canceled') THEN
    IF _ex.state = 'failed' THEN RETURN jsonb_build_object('outcome','unchanged','state','failed'); END IF;
    IF _ex.state = 'paid' OR (_ex.state = 'needs_review' AND EXISTS (SELECT 1 FROM public.payout_requests WHERE id = _id AND status::text = 'completed')) THEN
      -- The bank sent a paid payout back: return exactly what this withdrawal took from each order.
      BEGIN
        PERFORM public.reverse_completed_payout(_id, COALESCE(NULLIF(left(_failure, 200), ''), 'The bank returned the payout'));
      EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS _err = MESSAGE_TEXT;
        UPDATE public.payout_executions SET state = 'needs_review', provider_status = _status, last_error = left('Returned by the bank, but the earnings record could not be restored: ' || _err, 300) WHERE payout_request_id = _id AND state <> 'needs_review';
        PERFORM public.withdrawal_log(_id, _seller, 'return_not_recorded', _from, 'needs_review', jsonb_build_object('payout', right(_payout_id, 6), 'error', left(_err, 300)), true);
        RETURN jsonb_build_object('outcome','needs_review','state','needs_review');
      END;
      UPDATE public.payout_executions SET state = 'returned', provider_payout_id = COALESCE(provider_payout_id, _payout_id), provider_status = _status, returned_at = now(), last_error = left(_failure, 300) WHERE payout_request_id = _id;
      PERFORM public.withdrawal_log(_id, _seller, 'returned', _from, 'returned', jsonb_build_object('payout', right(_payout_id, 6), 'reason', left(_failure, 300)), true);
      PERFORM public.withdrawal_tell_seller(_seller, 'Your bank returned your withdrawal. The amount is back in your available balance; please check your bank details.');
      RETURN jsonb_build_object('outcome','returned','state','returned');
    END IF;
    PERFORM public.fail_payout(_id, left('Bank payout ' || _status || COALESCE(': ' || NULLIF(_failure, ''), ''), 300));
    UPDATE public.payout_executions SET state = 'failed', provider_payout_id = COALESCE(provider_payout_id, _payout_id), provider_status = _status, failed_at = now(), last_error = left(_failure, 300), lease_owner = NULL, lease_until = NULL WHERE payout_request_id = _id;
    PERFORM public.withdrawal_log(_id, _seller, 'failed', _from, 'failed', jsonb_build_object('payout', right(_payout_id, 6), 'status', _status, 'reason', left(_failure, 300)), true);
    PERFORM public.withdrawal_tell_seller(_seller, 'Your withdrawal did not reach your bank. The amount is back in your available balance; please check your bank details.');
    RETURN jsonb_build_object('outcome','failed','state','failed');
  END IF;

  PERFORM public.withdrawal_log(_id, _seller, 'unknown_status', _from, _from, jsonb_build_object('status', _status), true);
  RETURN jsonb_build_object('outcome','unchanged','state', _ex.state);
END$function$;

-- Work list for the sender: new requests (oldest first), interrupted sends that are due, and payouts awaiting the bank.
CREATE OR REPLACE FUNCTION public.withdrawal_due(_limit integer)
 RETURNS TABLE (payout_request_id uuid, kind text, seller_id uuid) LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $function$
  (SELECT r.id, 'new'::text, r.user_id FROM public.payout_requests r
     WHERE r.status::text = 'requested' AND NOT EXISTS (SELECT 1 FROM public.payout_executions e WHERE e.payout_request_id = r.id)
     ORDER BY r.requested_at, r.id LIMIT GREATEST(1, LEAST(COALESCE(_limit, 20), 100)))
  UNION ALL
  (SELECT e.payout_request_id, 'resume'::text, e.seller_id FROM public.payout_executions e
     WHERE e.state = 'sending' AND e.next_attempt_at <= now() AND (e.lease_until IS NULL OR e.lease_until <= now())
     ORDER BY e.started_at LIMIT GREATEST(1, LEAST(COALESCE(_limit, 20), 100)))
  UNION ALL
  (SELECT e.payout_request_id, 'confirm'::text, e.seller_id FROM public.payout_executions e
     WHERE e.state = 'submitted' ORDER BY e.submitted_at LIMIT GREATEST(1, LEAST(COALESCE(_limit, 20), 100)));
$function$;

-- Daily reconciliation of the records themselves. Reads only; each list should be empty.
CREATE OR REPLACE FUNCTION public.withdrawal_reconciliation_report()
 RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT jsonb_build_object(
    'checked_at', now(),
    'processing_without_sending_record', (SELECT COALESCE(jsonb_agg(r.id ORDER BY r.requested_at), '[]'::jsonb) FROM public.payout_requests r
        WHERE r.status::text = 'processing' AND NOT EXISTS (SELECT 1 FROM public.payout_executions e WHERE e.payout_request_id = r.id)),
    'completed_without_confirmed_payout', (SELECT COALESCE(jsonb_agg(r.id ORDER BY r.requested_at), '[]'::jsonb) FROM public.payout_requests r
        WHERE r.status::text = 'completed' AND NOT EXISTS (SELECT 1 FROM public.payout_executions e WHERE e.payout_request_id = r.id AND e.state = 'paid' AND e.provider_payout_id = r.stripe_transfer_id)),
    'paid_but_not_completed', (SELECT COALESCE(jsonb_agg(e.payout_request_id), '[]'::jsonb) FROM public.payout_executions e JOIN public.payout_requests r ON r.id = e.payout_request_id
        WHERE e.state = 'paid' AND r.status::text <> 'completed'),
    'open_but_request_closed', (SELECT COALESCE(jsonb_agg(e.payout_request_id), '[]'::jsonb) FROM public.payout_executions e JOIN public.payout_requests r ON r.id = e.payout_request_id
        WHERE e.state IN ('sending','submitted') AND r.status::text <> 'processing'),
    'completed_amount_not_matching_orders', (SELECT COALESCE(jsonb_agg(x.id), '[]'::jsonb) FROM (
        SELECT r.id FROM public.payout_requests r LEFT JOIN public.payout_ledger_events l
          ON l.event = 'payout_allocated' AND l.details->>'payout_request_id' = r.id::text
        WHERE r.status::text = 'completed' GROUP BY r.id, r.amount_cents HAVING COALESCE(sum(l.amount_cents), 0) <> r.amount_cents) x),
    'sending_longer_than_one_hour', (SELECT COALESCE(jsonb_agg(e.payout_request_id), '[]'::jsonb) FROM public.payout_executions e WHERE e.state = 'sending' AND e.started_at < now() - interval '1 hour'),
    'awaiting_bank_longer_than_seven_days', (SELECT COALESCE(jsonb_agg(e.payout_request_id), '[]'::jsonb) FROM public.payout_executions e WHERE e.state = 'submitted' AND e.submitted_at < now() - interval '7 days'),
    'needs_review', (SELECT COALESCE(jsonb_agg(e.payout_request_id), '[]'::jsonb) FROM public.payout_executions e WHERE e.state = 'needs_review'),
    'in_progress_cents', (SELECT COALESCE(sum(amount_cents), 0) FROM public.payout_requests WHERE status::text IN ('requested','processing')),
    'paid_cents', (SELECT COALESCE(sum(amount_cents), 0) FROM public.payout_executions WHERE state = 'paid'),
    'alerts_last_day', (SELECT count(*) FROM public.payout_execution_events WHERE alert AND created_at > now() - interval '1 day'));
$function$;

-- Server only.
REVOKE ALL ON FUNCTION public.withdrawal_log(uuid, uuid, text, text, text, jsonb, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.withdrawal_tell_seller(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.withdrawal_begin(uuid, text, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.withdrawal_uncertain(uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.withdrawal_refused(uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.withdrawal_apply_provider_state(uuid, text, text, integer, text, text, boolean, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.withdrawal_due(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.withdrawal_reconciliation_report() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.payout_executions_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.payout_execution_events_permanent() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.withdrawal_begin(uuid, text, text, text, text, text, text), public.withdrawal_uncertain(uuid, text, text),
  public.withdrawal_refused(uuid, text, text), public.withdrawal_apply_provider_state(uuid, text, text, integer, text, text, boolean, text, text),
  public.withdrawal_due(integer), public.withdrawal_reconciliation_report() TO service_role;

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
