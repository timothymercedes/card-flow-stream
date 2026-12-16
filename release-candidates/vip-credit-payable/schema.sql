-- An approved commission credit (VIP weekly credit, staff credit) becomes money the seller can withdraw.
-- How sellers are paid today: a sale is a destination charge, so the seller's share is already in the seller's own
-- payout account and a withdrawal is a bank payout from that account. A credit is therefore funded by ONE transfer
-- from PullBid Live's own balance (company revenue, the commission it gives back) to that same account, confirmed by
-- the provider, and only then counted as withdrawable. It is never taken from another seller, customer money, sales
-- tax or a reserve, and it is never sent twice (one fund per credit, one transfer per fund, provider retry key).
-- Withdrawable = the seller's release percentage of the credit, less what was already withdrawn, taken back or debited.
-- Order earnings are always used first, so a seller without credits sees no change in any withdrawal step.
-- Sending is done by server code only where the Owner has released it (SELLER_CREDIT_FUNDING_RELEASED) or on isolated test data.
-- Applies after withdrawal-concurrency, withdrawal-execution, local-pickup-protection and commission-adjustment-ledger.

CREATE TABLE IF NOT EXISTS public.seller_credit_funds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  adjustment_id uuid NOT NULL UNIQUE REFERENCES public.seller_commission_adjustments(id),
  review_id uuid,
  seller_id uuid NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  environment text NOT NULL CHECK (environment IN ('test','live')),
  provider_account_id text NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  state text NOT NULL DEFAULT 'sending' CHECK (state IN ('sending','funded','failed','needs_review','reversed')),
  transfer_id text UNIQUE,
  paid_out_cents bigint NOT NULL DEFAULT 0 CHECK (paid_out_cents >= 0),
  reversed_cents bigint NOT NULL DEFAULT 0 CHECK (reversed_cents >= 0),
  attempts int NOT NULL DEFAULT 1,
  last_error text,
  started_at timestamptz NOT NULL DEFAULT now(),
  funded_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (reversed_cents <= amount_cents),
  CHECK (state <> 'funded' OR transfer_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS seller_credit_funds_seller_idx ON public.seller_credit_funds(seller_id, state);
ALTER TABLE public.seller_credit_funds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.seller_credit_funds FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.seller_credit_funds TO authenticated;
GRANT ALL ON public.seller_credit_funds TO service_role;
DROP POLICY IF EXISTS "Sellers and owner read credit funds" ON public.seller_credit_funds;
CREATE POLICY "Sellers and owner read credit funds" ON public.seller_credit_funds FOR SELECT TO authenticated
  USING (seller_id = auth.uid() OR public.has_role(auth.uid(), 'owner') OR public.has_role(auth.uid(), 'admin'));

CREATE TABLE IF NOT EXISTS public.seller_credit_fund_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fund_id uuid, adjustment_id uuid NOT NULL, seller_id uuid NOT NULL,
  event text NOT NULL, amount_cents bigint, details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.seller_credit_fund_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.seller_credit_fund_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.seller_credit_fund_events TO authenticated;
GRANT ALL ON public.seller_credit_fund_events TO service_role;
DROP POLICY IF EXISTS "Owner reads credit fund history" ON public.seller_credit_fund_events;
CREATE POLICY "Owner reads credit fund history" ON public.seller_credit_fund_events FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'owner') OR public.has_role(auth.uid(), 'admin'));
CREATE OR REPLACE FUNCTION public.seller_credit_fund_events_permanent() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN RAISE EXCEPTION 'Credit funding history is permanent'; END $$;
DROP TRIGGER IF EXISTS seller_credit_fund_events_permanent ON public.seller_credit_fund_events;
CREATE TRIGGER seller_credit_fund_events_permanent BEFORE UPDATE OR DELETE ON public.seller_credit_fund_events
  FOR EACH ROW EXECUTE FUNCTION public.seller_credit_fund_events_permanent();

-- A fund's identity and amount never change, counters never go below zero or beyond the amount, and a fund cannot be removed.
CREATE OR REPLACE FUNCTION public.seller_credit_funds_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'A credit fund cannot be removed'; END IF;
  IF NEW.adjustment_id <> OLD.adjustment_id OR NEW.seller_id <> OLD.seller_id OR NEW.amount_cents <> OLD.amount_cents
     OR NEW.environment <> OLD.environment OR NEW.idempotency_key <> OLD.idempotency_key THEN
    RAISE EXCEPTION 'A credit fund''s seller, credit, amount and retry key cannot change'; END IF;
  IF OLD.transfer_id IS NOT NULL AND NEW.transfer_id IS DISTINCT FROM OLD.transfer_id THEN RAISE EXCEPTION 'A credit fund keeps its one transfer'; END IF;
  IF NEW.paid_out_cents + NEW.reversed_cents > NEW.amount_cents THEN RAISE EXCEPTION 'A credit cannot be withdrawn and taken back for more than its amount'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS seller_credit_funds_guard ON public.seller_credit_funds;
CREATE TRIGGER seller_credit_funds_guard BEFORE UPDATE OR DELETE ON public.seller_credit_funds
  FOR EACH ROW EXECUTE FUNCTION public.seller_credit_funds_guard();

-- What one funded credit still lets the seller withdraw.
CREATE OR REPLACE FUNCTION public.seller_credit_fund_available(_fund uuid) RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN f.state <> 'funded' THEN 0 ELSE GREATEST(0,
      floor(f.amount_cents * public.seller_release_pct(f.seller_id) / 100.0)::bigint
      - f.paid_out_cents
      - GREATEST(f.reversed_cents, COALESCE((SELECT sum(a.amount_cents) FROM public.seller_commission_adjustments a
          WHERE a.seller_id = f.seller_id AND a.adjustment_type = 'manual_debit' AND a.review_id IS NOT NULL AND a.review_id = f.review_id), 0))) END
  FROM public.seller_credit_funds f WHERE f.id = _fund
$$;
CREATE OR REPLACE FUNCTION public.seller_credit_available_cents(_seller uuid) RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(sum(public.seller_credit_fund_available(f.id)), 0)::bigint FROM public.seller_credit_funds f
   WHERE f.seller_id = _seller AND f.state = 'funded'
$$;

-- What an approved week's credit should be today (a refund or dispute after approval lowers it).
CREATE OR REPLACE FUNCTION public.vip_credit_due_now(_review uuid) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v public.seller_weekly_vip_reviews;
BEGIN
  SELECT * INTO v FROM public.seller_weekly_vip_reviews WHERE id = _review;
  IF NOT FOUND THEN RETURN 0; END IF;
  v := public.refresh_seller_vip_review(v.seller_id, v.week_start);
  RETURN v.potential_vip_rebate_cents;
END $$;

-- Step 1 of sending: claim the credit. One fund per credit; a repeat returns the same retry key.
CREATE OR REPLACE FUNCTION public.credit_fund_begin(_adjustment uuid, _environment text, _account text, _worker text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.seller_commission_adjustments; f public.seller_credit_funds; _linked text; _due bigint; _n int;
BEGIN
  IF _environment NOT IN ('test','live') THEN RAISE EXCEPTION 'Unknown payment environment'; END IF;
  IF _worker IS NULL OR length(_worker) < 4 THEN RAISE EXCEPTION 'A sender name is required'; END IF;
  SELECT * INTO a FROM public.seller_commission_adjustments WHERE id = _adjustment;
  IF NOT FOUND THEN RAISE EXCEPTION 'Credit not found'; END IF;
  IF a.adjustment_type NOT IN ('vip_credit','manual_credit','dispute_reconsideration') OR a.amount_cents <= 0 THEN RAISE EXCEPTION 'Only a credit can be sent to a seller'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('payout:' || a.seller_id::text));
  SELECT * INTO f FROM public.seller_credit_funds WHERE adjustment_id = _adjustment FOR UPDATE;
  IF FOUND THEN
    IF f.state = 'funded' THEN RETURN jsonb_build_object('outcome','done','transfer_id', f.transfer_id); END IF;
    IF f.state IN ('needs_review','reversed') THEN RETURN jsonb_build_object('outcome','skip','reason','state:' || f.state); END IF;
    IF f.environment <> _environment OR f.provider_account_id <> _account THEN
      UPDATE public.seller_credit_funds SET state = 'needs_review', last_error = 'The seller account changed while this credit was being sent', updated_at = now() WHERE id = f.id;
      INSERT INTO public.seller_credit_fund_events(fund_id, adjustment_id, seller_id, event, details) VALUES (f.id, _adjustment, a.seller_id, 'account_changed', jsonb_build_object('worker', _worker));
      RETURN jsonb_build_object('outcome','skip','reason','needs_review');
    END IF;
    UPDATE public.seller_credit_funds SET state = 'sending', attempts = attempts + 1, updated_at = now() WHERE id = f.id RETURNING * INTO f;
    INSERT INTO public.seller_credit_fund_events(fund_id, adjustment_id, seller_id, event, details) VALUES (f.id, _adjustment, a.seller_id, 'attempt', jsonb_build_object('attempt', f.attempts, 'worker', _worker));
    RETURN jsonb_build_object('outcome','send','reconcile_first', true, 'idempotency_key', f.idempotency_key, 'amount_cents', f.amount_cents, 'account', f.provider_account_id, 'seller_id', f.seller_id, 'fund_id', f.id);
  END IF;
  IF _environment = 'live' THEN SELECT stripe_account_id INTO _linked FROM public.stripe_accounts WHERE seller_id = a.seller_id;
  ELSE SELECT stripe_account_id INTO _linked FROM public.stripe_test_accounts WHERE seller_id = a.seller_id; END IF;
  IF _linked IS NULL OR _linked <> _account THEN RAISE EXCEPTION 'The payout account is not the one on record for this seller'; END IF;
  SELECT count(*) INTO _n FROM public.account_holds WHERE user_id = a.seller_id AND status = 'active';
  IF _n > 0 OR EXISTS (SELECT 1 FROM public.seller_trust WHERE user_id = a.seller_id AND frozen) THEN
    INSERT INTO public.seller_credit_fund_events(adjustment_id, seller_id, event, details) VALUES (_adjustment, a.seller_id, 'held', jsonb_build_object('reason', CASE WHEN _n > 0 THEN 'account_hold' ELSE 'earnings_frozen' END));
    RETURN jsonb_build_object('outcome','held','reason', CASE WHEN _n > 0 THEN 'account_hold' ELSE 'earnings_frozen' END);
  END IF;
  -- A refund or dispute after approval: the credit on record is now more than the week earns. Nothing is sent; staff decide.
  IF a.adjustment_type = 'vip_credit' AND a.review_id IS NOT NULL THEN
    _due := public.vip_credit_due_now(a.review_id);
    IF _due < a.amount_cents THEN
      INSERT INTO public.seller_credit_fund_events(adjustment_id, seller_id, event, amount_cents, details) VALUES (_adjustment, a.seller_id, 'review_needed', a.amount_cents, jsonb_build_object('due_now_cents', _due));
      RETURN jsonb_build_object('outcome','review','reason','credit_exceeds_week','due_now_cents', _due, 'credit_cents', a.amount_cents);
    END IF;
  END IF;
  INSERT INTO public.seller_credit_funds(adjustment_id, review_id, seller_id, amount_cents, environment, provider_account_id, idempotency_key)
  VALUES (_adjustment, a.review_id, a.seller_id, a.amount_cents, _environment, _account, 'seller-credit:' || _environment || ':' || _adjustment::text) RETURNING * INTO f;
  INSERT INTO public.seller_credit_fund_events(fund_id, adjustment_id, seller_id, event, amount_cents, details) VALUES (f.id, _adjustment, a.seller_id, 'claimed', f.amount_cents, jsonb_build_object('worker', _worker));
  RETURN jsonb_build_object('outcome','send','reconcile_first', false, 'idempotency_key', f.idempotency_key, 'amount_cents', f.amount_cents, 'account', f.provider_account_id, 'seller_id', f.seller_id, 'fund_id', f.id);
END $$;

-- Step 2: the provider confirmed the transfer. Safe to repeat; a transfer of another amount, account or mode is refused.
CREATE OR REPLACE FUNCTION public.credit_fund_confirm(_adjustment uuid, _transfer_id text, _amount_cents bigint, _account text, _livemode boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE f public.seller_credit_funds;
BEGIN
  IF _transfer_id IS NULL OR _transfer_id !~ '^tr_[A-Za-z0-9]+$' THEN RAISE EXCEPTION 'A transfer is required'; END IF;
  SELECT * INTO f FROM public.seller_credit_funds WHERE adjustment_id = _adjustment;
  IF NOT FOUND THEN RAISE EXCEPTION 'This credit was never claimed for sending'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('payout:' || f.seller_id::text));
  SELECT * INTO f FROM public.seller_credit_funds WHERE adjustment_id = _adjustment FOR UPDATE;
  IF f.state = 'funded' AND f.transfer_id = _transfer_id THEN RETURN jsonb_build_object('already', true, 'transfer_id', f.transfer_id); END IF;
  IF f.state <> 'sending' THEN RAISE EXCEPTION 'A % credit cannot be confirmed', f.state; END IF;
  IF _amount_cents <> f.amount_cents OR _account <> f.provider_account_id OR (_livemode <> (f.environment = 'live')) THEN
    UPDATE public.seller_credit_funds SET state = 'needs_review', last_error = 'The provider transfer does not match this credit', updated_at = now() WHERE id = f.id;
    INSERT INTO public.seller_credit_fund_events(fund_id, adjustment_id, seller_id, event, amount_cents, details) VALUES (f.id, _adjustment, f.seller_id, 'mismatch', _amount_cents, jsonb_build_object('transfer_id', _transfer_id, 'account', _account, 'livemode', _livemode));
    RETURN jsonb_build_object('already', false, 'mismatch', true);
  END IF;
  UPDATE public.seller_credit_funds SET state = 'funded', transfer_id = _transfer_id, funded_at = now(), last_error = NULL, updated_at = now() WHERE id = f.id;
  INSERT INTO public.seller_credit_fund_events(fund_id, adjustment_id, seller_id, event, amount_cents, details) VALUES (f.id, _adjustment, f.seller_id, 'funded', f.amount_cents, jsonb_build_object('transfer_id', _transfer_id));
  RETURN jsonb_build_object('already', false, 'transfer_id', _transfer_id);
END $$;

-- The provider refused (for example PullBid Live's balance does not cover it yet). Nothing moved; it can be tried again.
CREATE OR REPLACE FUNCTION public.credit_fund_failed(_adjustment uuid, _error text, _certain boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE f public.seller_credit_funds;
BEGIN
  SELECT * INTO f FROM public.seller_credit_funds WHERE adjustment_id = _adjustment FOR UPDATE;
  IF NOT FOUND OR f.state <> 'sending' THEN RETURN; END IF;
  UPDATE public.seller_credit_funds SET state = CASE WHEN _certain THEN 'failed' ELSE 'sending' END, last_error = left(COALESCE(_error,''), 500), updated_at = now() WHERE id = f.id;
  INSERT INTO public.seller_credit_fund_events(fund_id, adjustment_id, seller_id, event, details) VALUES (f.id, _adjustment, f.seller_id, CASE WHEN _certain THEN 'refused' ELSE 'uncertain' END, jsonb_build_object('error', left(COALESCE(_error,''), 500)));
END $$;

-- A provider-confirmed take-back of a credit (transfer reversal). Only what the seller has not withdrawn can come back.
CREATE OR REPLACE FUNCTION public.credit_fund_reversed(_adjustment uuid, _reversal_id text, _amount_cents bigint, _reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE f public.seller_credit_funds;
BEGIN
  IF _reason IS NULL OR length(btrim(_reason)) < 3 THEN RAISE EXCEPTION 'A reason is required'; END IF;
  IF _reversal_id IS NULL OR _reversal_id !~ '^trr_[A-Za-z0-9]+$' THEN RAISE EXCEPTION 'A provider reversal is required'; END IF;
  SELECT * INTO f FROM public.seller_credit_funds WHERE adjustment_id = _adjustment;
  IF NOT FOUND THEN RAISE EXCEPTION 'This credit was never sent'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('payout:' || f.seller_id::text));
  SELECT * INTO f FROM public.seller_credit_funds WHERE adjustment_id = _adjustment FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.seller_credit_fund_events e WHERE e.fund_id = f.id AND e.event = 'reversed' AND e.details->>'reversal_id' = _reversal_id) THEN
    RETURN jsonb_build_object('already', true, 'reversed_cents', f.reversed_cents); END IF;
  IF f.state NOT IN ('funded','reversed') THEN RAISE EXCEPTION 'Only a sent credit can be taken back'; END IF;
  IF COALESCE(_amount_cents, 0) <= 0 OR f.reversed_cents + _amount_cents > f.amount_cents - f.paid_out_cents THEN
    RAISE EXCEPTION 'Only the part of a credit the seller has not withdrawn can be taken back'; END IF;
  UPDATE public.seller_credit_funds SET reversed_cents = reversed_cents + _amount_cents,
    state = CASE WHEN reversed_cents + _amount_cents >= amount_cents THEN 'reversed' ELSE state END, updated_at = now() WHERE id = f.id RETURNING * INTO f;
  INSERT INTO public.seller_credit_fund_events(fund_id, adjustment_id, seller_id, event, amount_cents, details) VALUES (f.id, _adjustment, f.seller_id, 'reversed', _amount_cents, jsonb_build_object('reversal_id', _reversal_id, 'reason', btrim(_reason)));
  RETURN jsonb_build_object('already', false, 'reversed_cents', f.reversed_cents);
END $$;

REVOKE ALL ON FUNCTION public.seller_credit_fund_available(uuid), public.seller_credit_available_cents(uuid), public.vip_credit_due_now(uuid),
  public.credit_fund_begin(uuid, text, text, text), public.credit_fund_confirm(uuid, text, bigint, text, boolean),
  public.credit_fund_failed(uuid, text, boolean), public.credit_fund_reversed(uuid, text, bigint, text),
  public.seller_credit_funds_guard(), public.seller_credit_fund_events_permanent() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.seller_credit_fund_available(uuid), public.seller_credit_available_cents(uuid), public.vip_credit_due_now(uuid),
  public.credit_fund_begin(uuid, text, text, text), public.credit_fund_confirm(uuid, text, bigint, text, boolean),
  public.credit_fund_failed(uuid, text, boolean), public.credit_fund_reversed(uuid, text, bigint, text) TO service_role;

-- ===== Existing steps, each changed in one place only (marked) =====
-- VIP credit: eligible delivered merchandise only.
CREATE OR REPLACE FUNCTION public.refresh_seller_vip_review(_seller_id uuid, _week_start timestamp with time zone)
 RETURNS seller_weekly_vip_reviews
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_week timestamptz := public.fee_week_start(_week_start);
  v_end timestamptz := ((v_week AT TIME ZONE 'America/New_York') + interval '7 days') AT TIME ZONE 'America/New_York';
  v_deadline timestamptz := ((v_week AT TIME ZONE 'America/New_York') + interval '21 days') AT TIME ZONE 'America/New_York';
  r record; v_row public.seller_weekly_vip_reviews; v_charged bigint; v_status text; v_credit bigint;
BEGIN
  WITH o AS (
    SELECT o.id, public.order_merch_cents(o.amount, o.shipping_amount) AS c,
      COALESCE((SELECT a.commission_cents FROM public.seller_commission_allocations a WHERE a.order_id = o.id AND a.status = 'confirmed'), 0) AS k,
      (o.delivered_at IS NOT NULL AND o.delivered_at <= v_deadline) AS delivered,
      EXISTS (SELECT 1 FROM public.disputes d WHERE d.order_id = o.id
              AND d.lifecycle_status IN ('opened','evidence_pending','under_review','escalated')) AS open_dispute,
      (o.refunded_at IS NOT NULL OR coalesce(o.status,'') IN ('refunded','cancelled','canceled')
        OR EXISTS (SELECT 1 FROM public.disputes d WHERE d.order_id = o.id
              AND d.lifecycle_status IN ('resolved_refund','resolved_partial','resolved_rebook'))) AS lost
    FROM public.orders o LEFT JOIN public.listings l ON l.id = o.listing_id
    WHERE o.seller_id = _seller_id AND o.payment_status IN ('paid','refunded')
      AND o.paid_at >= v_week AND o.paid_at < v_end
      AND (l.channel IS NULL OR l.channel = 'marketplace')
  )
  SELECT coalesce(sum(c),0)::bigint total,
         coalesce(sum(c) FILTER (WHERE delivered AND NOT lost),0)::bigint verified,
         coalesce(sum(c) FILTER (WHERE NOT delivered AND NOT lost),0)::bigint pending,
         coalesce(sum(c) FILTER (WHERE delivered AND NOT lost AND open_dispute),0)::bigint disputed,
         count(*)::int n, count(*) FILTER (WHERE delivered AND NOT lost)::int nd,
         count(*) FILTER (WHERE open_dispute)::int nod,
         coalesce(sum(c) FILTER (WHERE delivered AND NOT lost AND NOT open_dispute),0)::bigint elig,
         coalesce(sum(k) FILTER (WHERE delivered AND NOT lost AND NOT open_dispute),0)::bigint elig_commission
  INTO r FROM o;

  SELECT coalesce(sum(a.commission_cents),0) INTO v_charged FROM public.seller_commission_allocations a
  WHERE a.seller_id = _seller_id AND a.week_start = v_week AND a.status = 'confirmed';

  -- The credit covers only eligible delivered merchandise: the commission actually charged on those orders less a flat 5% of them.
  -- Undelivered, refunded, cancelled and disputed orders earn no credit (Owner, Dec 12 2026).
  v_credit := GREATEST(0, r.elig_commission - round(r.elig * 0.05)::bigint);

  v_status := CASE WHEN now() < v_end THEN 'in_progress'
                   WHEN (r.verified - r.disputed) >= 650000 THEN 'pending_review'
                   WHEN now() < v_deadline THEN 'in_progress'
                   ELSE 'not_qualified' END;

  INSERT INTO public.seller_weekly_vip_reviews AS v (seller_id, week_start, week_end, review_deadline,
    total_paid_sales_cents, verified_delivered_cents, pending_delivery_cents, disputed_excluded_cents, eligible_vip_sales_cents,
    total_orders_count, delivered_orders_count, active_disputes_count, delivery_performance_pct,
    standard_commission_cents, potential_vip_rebate_cents, status, last_calculated_at)
  VALUES (_seller_id, v_week, v_end, v_deadline, r.total, r.verified, r.pending, r.disputed, r.verified - r.disputed,
    r.n, r.nd, r.nod, CASE WHEN r.n > 0 THEN round(100.0 * r.nd / r.n, 2) ELSE 0 END,
    v_charged, v_credit, v_status, now())
  ON CONFLICT (seller_id, week_start) DO UPDATE SET
    total_paid_sales_cents = EXCLUDED.total_paid_sales_cents, verified_delivered_cents = EXCLUDED.verified_delivered_cents,
    pending_delivery_cents = EXCLUDED.pending_delivery_cents, disputed_excluded_cents = EXCLUDED.disputed_excluded_cents,
    eligible_vip_sales_cents = EXCLUDED.eligible_vip_sales_cents, total_orders_count = EXCLUDED.total_orders_count,
    delivered_orders_count = EXCLUDED.delivered_orders_count, active_disputes_count = EXCLUDED.active_disputes_count,
    delivery_performance_pct = EXCLUDED.delivery_performance_pct, standard_commission_cents = EXCLUDED.standard_commission_cents,
    potential_vip_rebate_cents = EXCLUDED.potential_vip_rebate_cents,
    status = CASE WHEN v.status IN ('approved','rejected') THEN v.status ELSE EXCLUDED.status END,
    last_calculated_at = now(), updated_at = now()
  RETURNING * INTO v_row;
  RETURN v_row;
END $function$;

-- Withdrawal request: credits already sent count as available.
CREATE OR REPLACE FUNCTION public.assert_payout_within_available_balance()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_available bigint;
  v_unscanned_count int;
  v_active_hold int;
  v_in_progress bigint;
BEGIN
  -- One withdrawal decision per seller at a time (carried from the withdrawal-concurrency repair).
  PERFORM pg_advisory_xact_lock(hashtext('payout:' || NEW.user_id::text));

  -- Block if active account hold
  SELECT COUNT(*) INTO v_active_hold
  FROM public.account_holds
  WHERE user_id = NEW.user_id AND status = 'active';
  IF v_active_hold > 0 THEN
    RAISE EXCEPTION 'Payouts are paused: your account has an active hold. Contact support.';
  END IF;

  -- Local Pickup protection: no withdrawal while the seller owes PullBid Live (earnings are applied to the debt first).
  IF NOT public.seller_withdrawal_allowed(NEW.user_id) THEN
    RAISE EXCEPTION 'Withdrawals are paused until the amount you owe PullBid Live has been recovered from your earnings.';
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

  -- Check available balance
  SELECT COALESCE(available_cents, 0) INTO v_available
  FROM public.v_seller_available_balance
  WHERE seller_id = NEW.user_id;
  -- Commission credits already sent to the seller's payout account are withdrawable too.
  v_available := COALESCE(v_available, 0) + public.seller_credit_available_cents(NEW.user_id);

  -- Withdrawals already in progress count against the balance (carried from the withdrawal-concurrency repair).
  SELECT COALESCE(sum(amount_cents), 0) INTO v_in_progress
  FROM public.payout_requests
  WHERE user_id = NEW.user_id AND status IN ('requested','processing');

  IF NEW.amount_cents > COALESCE(v_available, 0) - v_in_progress THEN
    RAISE EXCEPTION 'Requested % cents exceeds available balance % cents. Funds are held until carrier confirmation.', NEW.amount_cents, GREATEST(0, COALESCE(v_available,0) - v_in_progress);
  END IF;

  RETURN NEW;
END$function$;

-- Sending: the coverage re-check counts them too.
CREATE OR REPLACE FUNCTION public.withdrawal_begin(_id uuid, _environment text, _account text, _destination text, _last4 text, _currency text, _worker text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  _available := COALESCE(_available, 0) + public.seller_credit_available_cents(_req.user_id);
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

-- Completion: order earnings first, then credits.
CREATE OR REPLACE FUNCTION public.complete_payout(_id uuid, _transfer_id text)
 RETURNS payout_requests
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  -- What order earnings do not cover comes from commission credits already sent to the seller's payout account, oldest first.
  IF remaining > 0 THEN
    FOR r IN
      SELECT f.id, public.seller_credit_fund_available(f.id)::int AS owed FROM public.seller_credit_funds f
       WHERE f.seller_id = _seller AND f.state = 'funded' ORDER BY f.funded_at, f.id FOR UPDATE
    LOOP
      EXIT WHEN remaining <= 0;
      CONTINUE WHEN r.owed <= 0;
      order_share := LEAST(remaining, r.owed);
      UPDATE public.seller_credit_funds SET paid_out_cents = paid_out_cents + order_share, updated_at = _now WHERE id = r.id;
      INSERT INTO public.payout_ledger_events(seller_id, order_id, event, amount_cents, reason, details)
      VALUES (_seller, NULL, 'payout_allocated', order_share, 'payout_completed', jsonb_build_object('release_pct', _pct, 'payout_request_id', _id, 'credit_fund_id', r.id));
      remaining := remaining - order_share;
    END LOOP;
  END IF;
  IF remaining > 0 THEN
    RAISE EXCEPTION 'This withdrawal is no longer covered by available earnings (% cents short). Nothing was recorded.', remaining;
  END IF;
  UPDATE public.payout_requests SET status = 'completed', stripe_transfer_id = _transfer_id, completed_at = _now, updated_at = _now
   WHERE id = _id RETURNING * INTO _row;
  RETURN _row;
END$function$;

-- Reversal: each part goes back where it came from.
CREATE OR REPLACE FUNCTION public.reverse_completed_payout(_id uuid, _reason text)
 RETURNS payout_requests
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
     WHERE e.seller_id = _seller AND e.event = 'payout_allocated' AND e.details->>'payout_request_id' = _id::text AND e.order_id IS NOT NULL
     GROUP BY e.order_id ORDER BY e.order_id
  LOOP
    PERFORM 1 FROM public.orders WHERE id = r.order_id FOR UPDATE;
    UPDATE public.orders SET payout_paid_amount_cents = GREATEST(0, COALESCE(payout_paid_amount_cents,0) - r.cents), payout_paid_at = NULL
     WHERE id = r.order_id;
    INSERT INTO public.payout_ledger_events(seller_id, order_id, event, amount_cents, reason, details)
    VALUES (_seller, r.order_id, 'adjustment', -r.cents, 'payout_reversed', jsonb_build_object('payout_request_id', _id, 'note', _reason));
    _total := _total + r.cents;
  END LOOP;
  -- The part that came from commission credits goes back to those credits.
  FOR r IN
    SELECT (e.details->>'credit_fund_id')::uuid AS fund_id, sum(e.amount_cents)::int AS cents FROM public.payout_ledger_events e
     WHERE e.seller_id = _seller AND e.event = 'payout_allocated' AND e.details->>'payout_request_id' = _id::text AND e.order_id IS NULL AND e.details ? 'credit_fund_id'
     GROUP BY 1 ORDER BY 1
  LOOP
    PERFORM 1 FROM public.seller_credit_funds WHERE id = r.fund_id FOR UPDATE;
    UPDATE public.seller_credit_funds SET paid_out_cents = GREATEST(0, paid_out_cents - r.cents), updated_at = now() WHERE id = r.fund_id;
    INSERT INTO public.payout_ledger_events(seller_id, order_id, event, amount_cents, reason, details)
    VALUES (_seller, NULL, 'adjustment', -r.cents, 'payout_reversed', jsonb_build_object('payout_request_id', _id, 'credit_fund_id', r.fund_id, 'note', _reason));
    _total := _total + r.cents;
  END LOOP;
  IF _total <> _row.amount_cents THEN
    RAISE EXCEPTION 'This withdrawal has no complete order record to reverse (% of % cents). It needs manual review; nothing was changed.', _total, _row.amount_cents;
  END IF;
  UPDATE public.payout_requests SET status = 'failed', reversed_at = now(), failure_reason = 'Reversed: ' || _reason, updated_at = now()
   WHERE id = _id RETURNING * INTO _row;
  RETURN _row;
END$function$;
