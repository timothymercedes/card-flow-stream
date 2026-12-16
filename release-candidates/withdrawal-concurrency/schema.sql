-- Seller withdrawal concurrency repair.
-- Keeps every existing rule (verification, account holds, unscanned labels, release percentage, timing, order holds).
-- Adds: one per-seller lock, withdrawals in progress counted against the balance, retry keys, a single claim,
-- completion that takes the amount from the seller's orders in the same step, failure release and reversal.

ALTER TABLE public.payout_requests ADD COLUMN IF NOT EXISTS request_key text;
ALTER TABLE public.payout_requests ADD COLUMN IF NOT EXISTS reversed_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS payout_requests_request_key_uniq ON public.payout_requests (user_id, request_key) WHERE request_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS payout_requests_transfer_uniq ON public.payout_requests (stripe_transfer_id) WHERE stripe_transfer_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS payout_requests_in_progress_idx ON public.payout_requests (user_id) WHERE status IN ('requested','processing');

-- The existing rule, with the lock and the in-progress amount added. Runs for every insert, whoever makes it.
CREATE OR REPLACE FUNCTION public.assert_payout_within_available_balance()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_available bigint;
  v_in_progress bigint;
  v_unscanned_count int;
  v_active_hold int;
BEGIN
  -- One withdrawal decision per seller at a time (same lock name as every other withdrawal step).
  PERFORM pg_advisory_xact_lock(hashtext('payout:' || NEW.user_id::text));

  -- Block if active account hold
  SELECT COUNT(*) INTO v_active_hold
  FROM public.account_holds
  WHERE user_id = NEW.user_id AND status = 'active';
  IF v_active_hold > 0 THEN
    RAISE EXCEPTION 'Payouts are paused: your account has an active hold. Contact support.';
  END IF;

  -- Block if any label-created order over 5 days without scan
  SELECT COUNT(*) INTO v_unscanned_count
  FROM public.orders
  WHERE seller_id = NEW.user_id
    AND shipping_status = 'label_created'
    AND first_scan_at IS NULL
    AND label_purchased_at < now() - interval '5 days';
  IF v_unscanned_count > 0 THEN
    RAISE EXCEPTION 'You have % shipment(s) where the carrier never scanned the label. Drop them off or void them before requesting payout.', v_unscanned_count;
  END IF;

  -- Check available balance, less withdrawals already in progress
  SELECT COALESCE(available_cents, 0) INTO v_available
  FROM public.v_seller_available_balance
  WHERE seller_id = NEW.user_id;

  SELECT COALESCE(sum(amount_cents), 0) INTO v_in_progress
  FROM public.payout_requests
  WHERE user_id = NEW.user_id AND status IN ('requested','processing');

  IF NEW.amount_cents > COALESCE(v_available, 0) - v_in_progress THEN
    RAISE EXCEPTION 'Requested % cents exceeds available balance % cents. Funds are held until carrier confirmation.', NEW.amount_cents, GREATEST(0, COALESCE(v_available,0) - v_in_progress);
  END IF;

  RETURN NEW;
END$function$;

-- A recorded withdrawal keeps its seller, amount and retry key; a finished one cannot be reopened.
CREATE OR REPLACE FUNCTION public.payout_requests_guard()
 RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
BEGIN
  IF NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.amount_cents IS DISTINCT FROM OLD.amount_cents
     OR NEW.request_key IS DISTINCT FROM OLD.request_key OR NEW.requested_at IS DISTINCT FROM OLD.requested_at THEN
    RAISE EXCEPTION 'A recorded withdrawal cannot be changed';
  END IF;
  IF OLD.stripe_transfer_id IS NOT NULL AND NEW.stripe_transfer_id IS DISTINCT FROM OLD.stripe_transfer_id THEN
    RAISE EXCEPTION 'The transfer of a withdrawal cannot be changed';
  END IF;
  IF OLD.reversed_at IS NOT NULL AND NEW.reversed_at IS DISTINCT FROM OLD.reversed_at THEN
    RAISE EXCEPTION 'A reversal cannot be changed';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status::text = 'requested' AND NEW.status::text IN ('processing','completed','failed','canceled') THEN NULL;
    ELSIF OLD.status::text = 'processing' AND NEW.status::text IN ('completed','failed') THEN NULL;
    ELSIF OLD.status::text = 'completed' AND NEW.status::text = 'failed' AND OLD.reversed_at IS NULL AND NEW.reversed_at IS NOT NULL THEN NULL;
    ELSE RAISE EXCEPTION 'A % withdrawal cannot become %', OLD.status, NEW.status;
    END IF;
  END IF;
  IF NEW.status::text = 'completed' AND NEW.stripe_transfer_id IS NULL THEN
    RAISE EXCEPTION 'A completed withdrawal needs its transfer';
  END IF;
  RETURN NEW;
END$function$;
DROP TRIGGER IF EXISTS trg_payout_requests_guard ON public.payout_requests;
CREATE TRIGGER trg_payout_requests_guard BEFORE UPDATE ON public.payout_requests FOR EACH ROW EXECUTE FUNCTION public.payout_requests_guard();

-- Request: server only. A retry with the same key returns the same withdrawal.
CREATE OR REPLACE FUNCTION public.seller_request_withdrawal(_seller uuid, _amount_cents integer, _key text)
 RETURNS public.payout_requests LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _row public.payout_requests;
BEGIN
  IF _seller IS NULL THEN RAISE EXCEPTION 'A seller is required'; END IF;
  IF _amount_cents IS NULL OR _amount_cents <= 0 THEN RAISE EXCEPTION 'Invalid payout amount'; END IF;
  IF _key IS NULL OR length(_key) < 8 OR length(_key) > 100 THEN RAISE EXCEPTION 'A retry key is required'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('payout:' || _seller::text));
  SELECT * INTO _row FROM public.payout_requests WHERE user_id = _seller AND request_key = _key;
  IF FOUND THEN
    IF _row.amount_cents <> _amount_cents THEN RAISE EXCEPTION 'This retry key was already used for a different amount'; END IF;
    RETURN _row;
  END IF;
  INSERT INTO public.payout_requests (user_id, amount_cents, status, request_key)
  VALUES (_seller, _amount_cents, 'requested', _key) RETURNING * INTO _row;
  RETURN _row;
END$function$;

-- Claim: only one sender may start moving a requested withdrawal. Returns nothing to every other caller.
CREATE OR REPLACE FUNCTION public.claim_payout(_id uuid)
 RETURNS public.payout_requests LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _row public.payout_requests; _seller uuid;
BEGIN
  SELECT user_id INTO _seller FROM public.payout_requests WHERE id = _id;
  IF _seller IS NULL THEN RAISE EXCEPTION 'Withdrawal not found'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('payout:' || _seller::text));
  UPDATE public.payout_requests SET status = 'processing', updated_at = now()
   WHERE id = _id AND status = 'requested' RETURNING * INTO _row;
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN _row;
END$function$;

-- Complete: takes the amount from the seller's eligible orders (oldest first, same rules as allocate_payout_to_orders)
-- in the same step, so the balance drops exactly when the reservation ends. Safe to repeat with the same transfer.
CREATE OR REPLACE FUNCTION public.complete_payout(_id uuid, _transfer_id text)
 RETURNS public.payout_requests LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _row public.payout_requests; _seller uuid; remaining int; r record; order_share int; _pct int; _now timestamptz := now();
BEGIN
  IF _transfer_id IS NULL OR length(btrim(_transfer_id)) = 0 THEN RAISE EXCEPTION 'A transfer is required to complete a withdrawal'; END IF;
  SELECT user_id INTO _seller FROM public.payout_requests WHERE id = _id;
  IF _seller IS NULL THEN RAISE EXCEPTION 'Withdrawal not found'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('payout:' || _seller::text));
  SELECT * INTO _row FROM public.payout_requests WHERE id = _id FOR UPDATE;
  IF _row.stripe_transfer_id = _transfer_id AND (_row.status::text = 'completed' OR _row.reversed_at IS NOT NULL) THEN RETURN _row; END IF;
  IF _row.status::text = 'completed' THEN RAISE EXCEPTION 'This withdrawal was already completed with another transfer'; END IF;
  IF _row.status::text NOT IN ('requested','processing') THEN RAISE EXCEPTION 'A % withdrawal cannot be completed', _row.status; END IF;
  IF EXISTS (SELECT 1 FROM public.payout_requests WHERE stripe_transfer_id = _transfer_id AND id <> _id) THEN
    RAISE EXCEPTION 'This transfer already completed another withdrawal';
  END IF;
  remaining := _row.amount_cents; _pct := public.seller_release_pct(_seller);
  FOR r IN
    SELECT id, GREATEST(0, floor(COALESCE(seller_payout_amount,0) * _pct) - COALESCE(payout_paid_amount_cents,0))::int AS owed
    FROM public.orders
    WHERE seller_id = _seller
      AND (carrier_delivered_at IS NOT NULL OR envelope_mailed_at IS NOT NULL)
      AND payout_eligible_at <= now()
      AND payout_paid_at IS NULL
      AND payment_status = 'paid'
      AND COALESCE(refunded_amount,0) = 0
      AND public.order_payout_block_reason(id) IS NULL
    ORDER BY payout_eligible_at ASC, id
    FOR UPDATE
  LOOP
    EXIT WHEN remaining <= 0;
    CONTINUE WHEN r.owed <= 0;
    order_share := LEAST(remaining, r.owed);
    UPDATE public.orders SET
      payout_paid_amount_cents = COALESCE(payout_paid_amount_cents,0) + order_share,
      payout_paid_at = CASE WHEN COALESCE(payout_paid_amount_cents,0) + order_share >= COALESCE(seller_payout_amount,0)*100
                            THEN _now ELSE payout_paid_at END
    WHERE id = r.id;
    INSERT INTO public.payout_ledger_events(seller_id, order_id, event, amount_cents, reason, details)
    VALUES (_seller, r.id, 'payout_allocated', order_share, 'payout_completed', jsonb_build_object('release_pct', _pct, 'payout_request_id', _id));
    remaining := remaining - order_share;
  END LOOP;
  IF remaining > 0 THEN
    RAISE EXCEPTION 'This withdrawal is no longer covered by available earnings (% cents short). Nothing was recorded.', remaining;
  END IF;
  UPDATE public.payout_requests SET status = 'completed', stripe_transfer_id = _transfer_id, completed_at = _now, updated_at = _now
   WHERE id = _id RETURNING * INTO _row;
  RETURN _row;
END$function$;

-- Fail: releases the reserved amount. Safe to repeat; the first reason is kept.
CREATE OR REPLACE FUNCTION public.fail_payout(_id uuid, _reason text)
 RETURNS public.payout_requests LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _row public.payout_requests; _seller uuid;
BEGIN
  SELECT user_id INTO _seller FROM public.payout_requests WHERE id = _id;
  IF _seller IS NULL THEN RAISE EXCEPTION 'Withdrawal not found'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('payout:' || _seller::text));
  SELECT * INTO _row FROM public.payout_requests WHERE id = _id FOR UPDATE;
  IF _row.status::text = 'failed' THEN RETURN _row; END IF;
  IF _row.status::text = 'completed' THEN RAISE EXCEPTION 'A completed withdrawal must be reversed, not failed'; END IF;
  IF _row.status::text NOT IN ('requested','processing') THEN RAISE EXCEPTION 'A % withdrawal cannot be failed', _row.status; END IF;
  UPDATE public.payout_requests SET status = 'failed', failure_reason = _reason, updated_at = now()
   WHERE id = _id RETURNING * INTO _row;
  RETURN _row;
END$function$;

-- Reverse: a completed withdrawal whose transfer came back. Returns exactly what this withdrawal took from each order.
CREATE OR REPLACE FUNCTION public.reverse_completed_payout(_id uuid, _reason text)
 RETURNS public.payout_requests LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _row public.payout_requests; _seller uuid; r record; _total bigint := 0;
BEGIN
  IF _reason IS NULL OR length(btrim(_reason)) < 3 THEN RAISE EXCEPTION 'A reason is required'; END IF;
  SELECT user_id INTO _seller FROM public.payout_requests WHERE id = _id;
  IF _seller IS NULL THEN RAISE EXCEPTION 'Withdrawal not found'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('payout:' || _seller::text));
  SELECT * INTO _row FROM public.payout_requests WHERE id = _id FOR UPDATE;
  IF _row.reversed_at IS NOT NULL THEN RETURN _row; END IF;
  IF _row.status::text <> 'completed' THEN RAISE EXCEPTION 'Only a completed withdrawal can be reversed'; END IF;
  FOR r IN
    SELECT e.order_id, sum(e.amount_cents)::int AS cents FROM public.payout_ledger_events e
     WHERE e.seller_id = _seller AND e.event = 'payout_allocated' AND e.details->>'payout_request_id' = _id::text
     GROUP BY e.order_id ORDER BY e.order_id
  LOOP
    PERFORM 1 FROM public.orders WHERE id = r.order_id FOR UPDATE;
    UPDATE public.orders SET payout_paid_amount_cents = GREATEST(0, COALESCE(payout_paid_amount_cents,0) - r.cents), payout_paid_at = NULL
     WHERE id = r.order_id;
    INSERT INTO public.payout_ledger_events(seller_id, order_id, event, amount_cents, reason, details)
    VALUES (_seller, r.order_id, 'adjustment', -r.cents, 'payout_reversed', jsonb_build_object('payout_request_id', _id, 'note', _reason));
    _total := _total + r.cents;
  END LOOP;
  IF _total <> _row.amount_cents THEN
    RAISE EXCEPTION 'This withdrawal has no complete order record to reverse (% of % cents). It needs manual review; nothing was changed.', _total, _row.amount_cents;
  END IF;
  UPDATE public.payout_requests SET status = 'failed', reversed_at = now(), failure_reason = 'Reversed: ' || _reason, updated_at = now()
   WHERE id = _id RETURNING * INTO _row;
  RETURN _row;
END$function$;

-- Server only. Members never call these; the app's server decides who the seller is from the signed-in session.
REVOKE ALL ON FUNCTION public.seller_request_withdrawal(uuid, integer, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_payout(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.complete_payout(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fail_payout(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reverse_completed_payout(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.payout_requests_guard() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.seller_request_withdrawal(uuid, integer, text), public.claim_payout(uuid), public.complete_payout(uuid, text), public.fail_payout(uuid, text), public.reverse_completed_payout(uuid, text) TO service_role;
-- The older member-callable request step is not used by the app and skipped the app's own checks.
REVOKE ALL ON FUNCTION public.request_payout(integer) FROM PUBLIC, anon, authenticated;
-- Browsers only read their own withdrawals.
REVOKE INSERT, UPDATE, DELETE ON public.payout_requests FROM anon, authenticated;
