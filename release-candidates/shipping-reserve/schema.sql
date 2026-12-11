-- Shipping Reserve — candidate, NOT applied live.
-- Owner reporting and Owner-only withdrawals for shipping money. It adds NO new money ledger: every figure is read from
-- the records that already exist (label costs, shipping cases, the earnings ledger, seller recovery records, platform payouts).
-- Needs shipping-margin-revenue and shipping-shortfall-recovery. Withdrawals are OFF until the Owner switches them on.
-- Separate from the Company Protection Reserve: nothing here reads or writes it.
DO $$ BEGIN
  IF to_regclass('public.shipping_label_costs') IS NULL OR to_regprocedure('public.order_shipping_position(uuid,text)') IS NULL THEN
    RAISE EXCEPTION 'install shipping-margin-revenue first'; END IF;
  IF to_regclass('public.seller_shipping_holds') IS NULL OR to_regclass('public.shipping_shortfall_debt_events') IS NULL THEN
    RAISE EXCEPTION 'install shipping-shortfall-recovery first'; END IF;
END $$;

-- A withdrawal of shipping money is an ordinary platform payout marked with its fund, so the existing overall limit
-- (compute_platform_available) keeps counting it and the same money can never be withdrawn twice.
ALTER TABLE public.platform_payouts ADD COLUMN IF NOT EXISTS fund text NOT NULL DEFAULT 'general';
ALTER TABLE public.platform_payouts DROP CONSTRAINT IF EXISTS platform_payouts_fund_check;
ALTER TABLE public.platform_payouts ADD CONSTRAINT platform_payouts_fund_check CHECK (fund IN ('general','shipping_reserve'));

CREATE TABLE IF NOT EXISTS public.shipping_reserve_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id), withdrawals_enabled boolean NOT NULL DEFAULT false,
  updated_by uuid, updated_at timestamptz NOT NULL DEFAULT now());
INSERT INTO public.shipping_reserve_settings(id) VALUES (true) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS public.shipping_reserve_settings_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, withdrawals_enabled boolean NOT NULL, changed_by uuid, changed_at timestamptz NOT NULL DEFAULT now());
REVOKE ALL ON public.shipping_reserve_settings, public.shipping_reserve_settings_history FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.shipping_reserve_settings, public.shipping_reserve_settings_history TO authenticated;
GRANT ALL ON public.shipping_reserve_settings, public.shipping_reserve_settings_history TO service_role;
ALTER TABLE public.shipping_reserve_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipping_reserve_settings_history ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Owner reads shipping reserve settings" ON public.shipping_reserve_settings;
CREATE POLICY "Owner reads shipping reserve settings" ON public.shipping_reserve_settings FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'owner'::public.app_role));
DROP POLICY IF EXISTS "Owner reads shipping reserve settings history" ON public.shipping_reserve_settings_history;
CREATE POLICY "Owner reads shipping reserve settings history" ON public.shipping_reserve_settings_history FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'owner'::public.app_role));
DROP TRIGGER IF EXISTS shipping_reserve_settings_history_permanent ON public.shipping_reserve_settings_history;
CREATE TRIGGER shipping_reserve_settings_history_permanent BEFORE UPDATE OR DELETE ON public.shipping_reserve_settings_history
  FOR EACH ROW EXECUTE FUNCTION public.shipping_recovery_records_permanent();

-- Owner only: allow or stop Shipping Reserve withdrawals. Every change is kept.
CREATE OR REPLACE FUNCTION public.set_shipping_reserve_withdrawals(_enabled boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  PERFORM public._assert_owner();
  IF _enabled IS NULL THEN RAISE EXCEPTION 'choose on or off'; END IF;
  UPDATE public.shipping_reserve_settings SET withdrawals_enabled = _enabled, updated_by = auth.uid(), updated_at = now() WHERE id;
  INSERT INTO public.shipping_reserve_settings_history(withdrawals_enabled, changed_by) VALUES (_enabled, auth.uid());
END $function$;
REVOKE ALL ON FUNCTION public.set_shipping_reserve_withdrawals(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_shipping_reserve_withdrawals(boolean) TO authenticated, service_role;

-- One line per order and label kind (real or test), traced to its order, seller, carrier and shipping case.
--   cash on the order      = collected - label cost + recovered from the seller
--   and always             = earned - label money still out + not yet recognised
-- so collections, surplus, recoveries and corrections are each counted once and the line proves itself.
CREATE OR REPLACE FUNCTION public.admin_shipping_reserve_entries(_since timestamptz DEFAULT NULL, _until timestamptz DEFAULT NULL)
RETURNS TABLE(order_id uuid, environment text, division text, seller_id uuid, label_count bigint, carriers text, first_label_at timestamptz,
  collected_cents bigint, label_cost_cents bigint, purchase_cents bigint, adjustments_cents bigint, label_refunds_cents bigint,
  shipped boolean, closed boolean, on_hold boolean, earned_cents bigint, pending_cents bigint, unrecognised_cents bigint,
  shortfall_cents bigint, platform_expense_cents bigint, seller_shortfall_cents bigint, review_cents bigint, recovered_cents bigint, outstanding_cents bigint,
  held_cents bigint, returned_cents bigint, hold_released_cents bigint, case_state text, case_origin text, reason_code text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
#variable_conflict use_column
BEGIN
  PERFORM public._assert_owner();
  RETURN QUERY
    WITH lab AS (
      SELECT l.order_id AS oid, l.environment AS env, min(l.division) AS dv, (array_agg(l.seller_id ORDER BY l.created_at))[1] AS sid, count(*) AS n,
             string_agg(DISTINCT l.carrier, ', ') AS crs, min(l.created_at) AS first_at,
             sum(l.cost_cents) AS purchase, sum(l.adjustment_cents) AS adj, sum(l.refunded_cents) AS refunds
      FROM public.shipping_label_costs l
      WHERE (_since IS NULL OR l.created_at >= _since) AND (_until IS NULL OR l.created_at < _until)
      GROUP BY l.order_id, l.environment)
    SELECT lab.oid, lab.env, lab.dv, lab.sid, lab.n::bigint, lab.crs, lab.first_at,
           p.collected_cents, p.label_cost_cents, lab.purchase::bigint, lab.adj::bigint, lab.refunds::bigint,
           p.shipped, p.closed, p.on_hold, p.target_cents,
           (CASE WHEN NOT p.shipped AND NOT p.closed THEN GREATEST(p.collected_cents - p.label_cost_cents, 0) ELSE 0 END)::bigint,
           (CASE WHEN p.shipped OR (p.closed AND p.label_cost_cents > p.collected_cents) THEN 0 ELSE p.collected_cents - p.label_cost_cents END)::bigint,
           p.shortfall_cents, p.platform_expense_cents, p.seller_shortfall_cents, p.review_cents, p.recovered_cents,
           GREATEST(p.shortfall_cents - p.platform_expense_cents - p.recovered_cents, 0)::bigint,
           COALESCE((SELECT sum(h.amount_cents - h.applied_cents - h.released_cents) FROM public.seller_shipping_holds h WHERE h.order_id = lab.oid AND h.environment = lab.env), 0)::bigint,
           COALESCE((SELECT sum(e.amount_cents) FROM public.shipping_shortfall_debt_events e WHERE e.order_id = lab.oid AND e.environment = lab.env AND e.kind IN ('returned_offset','returned_credit','return_due')), 0)::bigint,
           COALESCE((SELECT sum(e.amount_cents) FROM public.shipping_shortfall_debt_events e WHERE e.order_id = lab.oid AND e.environment = lab.env AND e.kind = 'hold_released'), 0)::bigint,
           c.state, c.origin, c.reason_code
    FROM lab CROSS JOIN LATERAL public.order_shipping_position(lab.oid, lab.env) p
    LEFT JOIN public.shipping_shortfall_cases c ON c.order_id = lab.oid AND c.environment = lab.env
    ORDER BY lab.first_at DESC, lab.oid, lab.env;
END $function$;
REVOKE ALL ON FUNCTION public.admin_shipping_reserve_entries(timestamptz, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_shipping_reserve_entries(timestamptz, timestamptz) TO authenticated, service_role;

-- Where the Shipping Reserve stands today (real labels only).
--   earned      = shipping surplus less PullBid Live's own verified shipping expenses, as written in the earnings ledger
--   expected    = the same figure worked out again from the rules; a difference means the ledger needs a re-check
--   net         = earned - on hold - label money still out - withdrawals (in progress and completed)
--   available   = net, never below zero and never above the overall platform balance
-- Seller recoveries only reduce "label money still out": they repay a label cost and are never earned a second time.
-- Amounts held from sellers during a dispute time and amounts due back to sellers are the sellers' money, never available.
CREATE OR REPLACE FUNCTION public.admin_shipping_reserve_position() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _earned bigint; _expected bigint; _hold bigint; _out bigint; _wp bigint; _wc bigint; _plat bigint; _sh bigint; _sc bigint; _net bigint; _on boolean;
BEGIN
  PERFORM public._assert_owner();
  SELECT COALESCE(sum(r.amount_cents), 0) INTO _earned FROM public.platform_revenue r WHERE r.kind = 'shipping_margin';
  SELECT COALESCE(sum(p.target_cents), 0) INTO _expected
    FROM (SELECT DISTINCT l.order_id FROM public.shipping_label_costs l WHERE l.environment = 'production') x
    CROSS JOIN LATERAL public.order_shipping_position(x.order_id, 'production') p;
  _hold := public.shipping_margin_on_hold_cents();
  _out := public.shipping_shortfall_outstanding_cents();
  SELECT COALESCE(sum(y.amount_cents) FILTER (WHERE y.status IN ('requested','processing')), 0), COALESCE(sum(y.amount_cents) FILTER (WHERE y.status = 'completed'), 0)
    INTO _wp, _wc FROM public.platform_payouts y WHERE y.fund = 'shipping_reserve';
  SELECT a.available_cents INTO _plat FROM public.compute_platform_available() a;
  SELECT COALESCE(sum(h.amount_cents - h.applied_cents - h.released_cents), 0) INTO _sh FROM public.seller_shipping_holds h WHERE h.environment = 'production';
  SELECT COALESCE(sum(k.amount_cents - k.used_cents), 0) INTO _sc FROM public.seller_earnings_credits k WHERE k.environment = 'production';
  SELECT s.withdrawals_enabled INTO _on FROM public.shipping_reserve_settings s WHERE s.id;
  _net := _earned - _hold - _out - _wp - _wc;
  RETURN jsonb_build_object('earned_cents', _earned, 'expected_cents', _expected, 'on_hold_cents', _hold, 'outstanding_cents', _out,
    'withdrawals_pending_cents', _wp, 'withdrawals_completed_cents', _wc, 'platform_available_cents', COALESCE(_plat, 0),
    'seller_holds_cents', _sh, 'seller_credits_cents', _sc, 'net_cents', _net,
    'available_cents', GREATEST(LEAST(_net, COALESCE(_plat, 0)), 0), 'withdrawals_enabled', COALESCE(_on, false));
END $function$;
REVOKE ALL ON FUNCTION public.admin_shipping_reserve_position() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_shipping_reserve_position() TO authenticated, service_role;

-- Owner only: ask to withdraw reconciled shipping funds. Refused while withdrawals are off, and refused above what is
-- available. One request at a time, so two requests can never both pass against the same balance.
CREATE OR REPLACE FUNCTION public.request_shipping_reserve_withdrawal(_amount_cents bigint, _destination text, _notes text DEFAULT NULL)
RETURNS public.platform_payouts LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _row public.platform_payouts; _avail bigint;
BEGIN
  PERFORM public._assert_owner();
  IF NOT COALESCE((SELECT s.withdrawals_enabled FROM public.shipping_reserve_settings s WHERE s.id), false) THEN
    RAISE EXCEPTION 'Shipping Reserve withdrawals are not switched on'; END IF;
  IF _destination NOT IN ('platform_bank','owner_personal') THEN RAISE EXCEPTION 'invalid destination'; END IF;
  IF _amount_cents IS NULL OR _amount_cents <= 0 THEN RAISE EXCEPTION 'invalid amount'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('shipping-reserve-withdrawal', 0));
  _avail := (public.admin_shipping_reserve_position()->>'available_cents')::bigint;
  IF _amount_cents > _avail THEN RAISE EXCEPTION 'amount exceeds available reconciled shipping funds'; END IF;
  INSERT INTO public.platform_payouts (requested_by, amount_cents, destination, notes, fund)
  VALUES (auth.uid(), _amount_cents, _destination, _notes, 'shipping_reserve') RETURNING * INTO _row;
  RETURN _row;
END $function$;
REVOKE ALL ON FUNCTION public.request_shipping_reserve_withdrawal(bigint, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_shipping_reserve_withdrawal(bigint, text, text) TO authenticated, service_role;
