-- Processing Reserve Account (Owner, Dec 17 2026). PREPARED, NOT APPLIED.
-- An internal ledger of buyer-paid card processing, reconciled against what Stripe really deducted.
-- Adds one ledger and five functions. Changes no fee, rate, order, payment or existing table, and moves no money.
CREATE TABLE public.processing_reserve_ledger (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  environment text NOT NULL CHECK (environment IN ('live','sandbox')),
  -- collected: buyer-paid processing received (+)      expense: Stripe's real processing deduction (-)
  -- refund: buyer-paid processing returned to a buyer (-) or a Stripe fee returned to PullBid (+)
  -- funding: Owner-authorized money from company revenue (+)   adjustment: Owner correction (+ or -)
  entry_kind text NOT NULL CHECK (entry_kind IN ('collected','expense','refund','funding','adjustment')),
  amount_cents bigint NOT NULL CHECK (amount_cents <> 0),
  -- Money Stripe has not released yet counts as pending until this moment.
  available_at timestamptz NOT NULL DEFAULT now(),
  -- One line per payment and kind: a combined Smart Checkout payment is one payment, so its fixed charge enters once.
  entry_key text NOT NULL,
  order_id uuid,
  stripe_payment_intent_id text,
  stripe_charge_id text,
  stripe_balance_transaction_id text,
  note text,
  created_by uuid,
  CONSTRAINT processing_reserve_entry_once UNIQUE (environment, entry_key),
  CONSTRAINT processing_reserve_sign CHECK (
    (entry_kind IN ('collected','funding') AND amount_cents > 0) OR (entry_kind = 'expense' AND amount_cents < 0) OR entry_kind IN ('refund','adjustment')),
  CONSTRAINT processing_reserve_owner_entries_explained CHECK (
    entry_kind NOT IN ('funding','adjustment') OR (created_by IS NOT NULL AND length(btrim(coalesce(note,''))) >= 10))
);
CREATE INDEX processing_reserve_ledger_env_time ON public.processing_reserve_ledger (environment, created_at DESC, id DESC);
CREATE INDEX processing_reserve_ledger_order ON public.processing_reserve_ledger (order_id) WHERE order_id IS NOT NULL;

-- Permanent history: a line is never changed or removed, by anyone. A mistake is corrected with a new adjustment line.
CREATE FUNCTION public.processing_reserve_ledger_locked() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN RAISE EXCEPTION 'The Processing Reserve history is permanent; add an adjustment instead'; END $$;
CREATE TRIGGER processing_reserve_ledger_no_change BEFORE UPDATE OR DELETE ON public.processing_reserve_ledger
  FOR EACH ROW EXECUTE FUNCTION public.processing_reserve_ledger_locked();
CREATE TRIGGER processing_reserve_ledger_no_truncate BEFORE TRUNCATE ON public.processing_reserve_ledger
  FOR EACH STATEMENT EXECUTE FUNCTION public.processing_reserve_ledger_locked();

ALTER TABLE public.processing_reserve_ledger ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.processing_reserve_ledger FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.processing_reserve_ledger TO authenticated;
GRANT SELECT, INSERT ON public.processing_reserve_ledger TO service_role;
CREATE POLICY processing_reserve_ledger_owner_read ON public.processing_reserve_ledger FOR SELECT TO authenticated
  USING ((select public.has_role((select auth.uid()), 'owner'::public.app_role)));

-- Payment steps (server only): record what was collected, what Stripe deducted, and what was returned.
-- Returns true when the line was added and false when that payment's line already existed (a retry adds nothing).
CREATE FUNCTION public.processing_reserve_record(
  _environment text, _kind text, _amount_cents bigint, _entry_key text, _order_id uuid DEFAULT NULL,
  _payment_intent text DEFAULT NULL, _charge text DEFAULT NULL, _balance_transaction text DEFAULT NULL,
  _available_at timestamptz DEFAULT NULL, _note text DEFAULT NULL) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE added bigint;
BEGIN
  IF _kind NOT IN ('collected','expense','refund') THEN RAISE EXCEPTION 'Only the Owner can add funding or adjustments'; END IF;
  IF length(btrim(coalesce(_entry_key,''))) = 0 THEN RAISE EXCEPTION 'A payment reference is required'; END IF;
  INSERT INTO public.processing_reserve_ledger(environment, entry_kind, amount_cents, entry_key, order_id, stripe_payment_intent_id, stripe_charge_id, stripe_balance_transaction_id, available_at, note)
  VALUES (_environment, _kind, _amount_cents, _kind || ':' || btrim(_entry_key), _order_id, _payment_intent, _charge, _balance_transaction, coalesce(_available_at, now()), _note)
  ON CONFLICT ON CONSTRAINT processing_reserve_entry_once DO NOTHING RETURNING id INTO added;
  RETURN added IS NOT NULL;
END $$;
REVOKE ALL ON FUNCTION public.processing_reserve_record(text, text, bigint, text, uuid, text, text, text, timestamptz, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.processing_reserve_record(text, text, bigint, text, uuid, text, text, text, timestamptz, text) TO service_role;

-- Owner only: put company revenue into the reserve (records the decision; it moves no money by itself).
CREATE FUNCTION public.owner_processing_reserve_fund(_environment text, _amount_cents bigint, _note text, _request_id uuid) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE line bigint;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'owner'::public.app_role) THEN RAISE EXCEPTION 'Only the Owner can fund the Processing Reserve'; END IF;
  IF _amount_cents IS NULL OR _amount_cents <= 0 THEN RAISE EXCEPTION 'Funding must be more than zero'; END IF;
  IF length(btrim(coalesce(_note,''))) < 10 THEN RAISE EXCEPTION 'Write the reason for this funding'; END IF;
  IF _request_id IS NULL THEN RAISE EXCEPTION 'A request reference is required'; END IF;
  INSERT INTO public.processing_reserve_ledger(environment, entry_kind, amount_cents, entry_key, note, created_by)
  VALUES (_environment, 'funding', _amount_cents, 'funding:' || _request_id, btrim(_note), auth.uid())
  ON CONFLICT ON CONSTRAINT processing_reserve_entry_once DO NOTHING RETURNING id INTO line;
  RETURN line;
END $$;
-- Owner only: a correction, up or down, with its written reason.
CREATE FUNCTION public.owner_processing_reserve_adjust(_environment text, _amount_cents bigint, _note text, _request_id uuid) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE line bigint;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'owner'::public.app_role) THEN RAISE EXCEPTION 'Only the Owner can adjust the Processing Reserve'; END IF;
  IF _amount_cents IS NULL OR _amount_cents = 0 THEN RAISE EXCEPTION 'An adjustment cannot be zero'; END IF;
  IF length(btrim(coalesce(_note,''))) < 10 THEN RAISE EXCEPTION 'Write the reason for this adjustment'; END IF;
  IF _request_id IS NULL THEN RAISE EXCEPTION 'A request reference is required'; END IF;
  INSERT INTO public.processing_reserve_ledger(environment, entry_kind, amount_cents, entry_key, note, created_by)
  VALUES (_environment, 'adjustment', _amount_cents, 'adjustment:' || _request_id, btrim(_note), auth.uid())
  ON CONFLICT ON CONSTRAINT processing_reserve_entry_once DO NOTHING RETURNING id INTO line;
  RETURN line;
END $$;

-- Owner only: where the reserve stands. Every figure is a sum of ledger lines; nothing is estimated.
CREATE FUNCTION public.owner_processing_reserve_position(_environment text DEFAULT 'live') RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE r record; balance bigint;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'owner'::public.app_role) THEN RAISE EXCEPTION 'Only the Owner can see the Processing Reserve'; END IF;
  SELECT coalesce(sum(amount_cents) FILTER (WHERE entry_kind = 'collected'), 0) AS collected,
         coalesce(-sum(amount_cents) FILTER (WHERE entry_kind = 'expense'), 0) AS expenses,
         coalesce(sum(amount_cents) FILTER (WHERE entry_kind = 'refund'), 0) AS refunds,
         coalesce(sum(amount_cents) FILTER (WHERE entry_kind = 'adjustment'), 0) AS adjustments,
         coalesce(sum(amount_cents) FILTER (WHERE entry_kind = 'funding'), 0) AS funding,
         coalesce(sum(amount_cents) FILTER (WHERE amount_cents > 0 AND available_at > now()), 0) AS pending,
         coalesce(sum(amount_cents), 0) AS total, count(*) AS lines
    INTO r FROM public.processing_reserve_ledger WHERE environment = _environment;
  balance := r.total;
  RETURN jsonb_build_object('environment', _environment, 'collected_cents', r.collected, 'processing_expenses_cents', r.expenses,
    'refunds_cents', r.refunds, 'adjustments_cents', r.adjustments, 'owner_funding_cents', r.funding,
    'pending_cents', r.pending, 'available_cents', balance - r.pending, 'balance_cents', balance,
    'surplus_cents', greatest(balance, 0), 'shortfall_cents', greatest(-balance, 0), 'lines', r.lines);
END $$;

REVOKE ALL ON FUNCTION public.owner_processing_reserve_fund(text, bigint, text, uuid), public.owner_processing_reserve_adjust(text, bigint, text, uuid), public.owner_processing_reserve_position(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_processing_reserve_fund(text, bigint, text, uuid), public.owner_processing_reserve_adjust(text, bigint, text, uuid), public.owner_processing_reserve_position(text) TO authenticated;
