-- Team test copy ONLY: fills the Shipping Reserve with realistic records so the Owner can inspect every section,
-- indicator, graph, report and withdrawal calculation. It never creates orders or payments: it works on paid test
-- orders the team already made through the real screens, and records label costs against them the way a label
-- purchase does, then lets the real steps run (surplus, shortfall, dispute time, hold, dispute, decision, refund,
-- carrier adjustment, recovery, return). Labels are entered as the kind the balance counts, which is exactly why
-- this must NEVER be run on the production database.
--   psql -v team_test_copy=yes -f team-test-seed.sql
-- Refuses without that confirmation, when label records not made by it exist, when it already ran, when
-- Shipping Reserve withdrawals are on, or with fewer than 12 suitable paid orders.
\if :{?team_test_copy}
\else
  \echo 'REFUSED: run only in the team test copy, with -v team_test_copy=yes'
  \quit
\endif
DO $seed$
DECLARE o record; i integer := 0; _n integer; _owner uuid; _ship bigint; _tx text; _due jsonb; _rel jsonb;
  _uid text;
BEGIN
  IF to_regclass('public.shipping_reserve_settings') IS NULL OR to_regclass('public.shipping_recovery_settings') IS NULL THEN
    RAISE EXCEPTION 'install the three shipping packages first'; END IF;
  IF EXISTS (SELECT 1 FROM public.shipping_label_costs WHERE transaction_id LIKE 'teamtest-%') THEN RAISE EXCEPTION 'the Shipping Reserve test records were already added'; END IF;
  IF EXISTS (SELECT 1 FROM public.shipping_label_costs) THEN RAISE EXCEPTION 'label records exist that this script did not make: this is not a fresh team test copy'; END IF;
  IF (SELECT withdrawals_enabled FROM public.shipping_reserve_settings) THEN RAISE EXCEPTION 'switch Shipping Reserve withdrawals off first'; END IF;
  SELECT count(*) INTO _n FROM public.orders x WHERE x.payment_status = 'paid' AND COALESCE(x.shipping_amount, 0) > 0 AND COALESCE(x.refunded_amount, 0) = 0;
  IF _n < 12 THEN RAISE EXCEPTION 'make at least 12 paid test orders with shipping first (found %)', _n; END IF;
  SELECT user_id INTO _owner FROM public.user_roles WHERE role = 'owner'::public.app_role LIMIT 1;
  IF _owner IS NULL THEN RAISE EXCEPTION 'give the Owner test account its role first'; END IF;
  -- recovery on, counting these records, with the Owner's 72-hour dispute time
  UPDATE public.shipping_recovery_settings SET enabled = true, environment = 'production', dispute_window_hours = 72 WHERE id;
  FOR o IN SELECT x.id, x.seller_id, round(x.shipping_amount * 100)::bigint AS ship_cents FROM public.orders x
            WHERE x.payment_status = 'paid' AND COALESCE(x.shipping_amount, 0) > 0 AND COALESCE(x.refunded_amount, 0) = 0
            ORDER BY (x.shipping_status IN ('shipped','in_transit','delivered')) DESC, x.created_at, x.id LIMIT 12 LOOP
    i := i + 1; _ship := o.ship_cents; _tx := 'teamtest-' || i::text;
    _uid := o.seller_id::text;
    IF i IN (1, 2, 3, 4, 12) THEN        -- label cheaper than the buyer paid: surplus
      PERFORM public.record_label_purchase(o.id, _tx, GREATEST(round(_ship * (0.45 + 0.1 * (i % 4)))::bigint, 1), CASE WHEN i % 2 = 0 THEN 'UPS' ELSE 'USPS' END, CASE WHEN i % 2 = 0 THEN 'Ground' ELSE 'Ground Advantage' END, 'production');
    ELSIF i = 11 THEN                    -- surplus label later refunded by the carrier
      PERFORM public.record_label_purchase(o.id, _tx, GREATEST(round(_ship * 0.6)::bigint, 1), 'USPS', 'Priority Mail', 'production');
      PERFORM public.record_label_refund(_tx, _tx || '-refund', 'SUCCESS');
    ELSIF i = 10 THEN                    -- the carrier charges more afterwards
      PERFORM public.record_label_purchase(o.id, _tx, GREATEST(round(_ship * 0.7)::bigint, 1), 'UPS', 'Ground', 'production');
      PERFORM public.record_label_adjustment(_tx, 150, _tx || '-adj', _owner, 'Carrier re-weighed the package');
    ELSE                                 -- label dearer than the buyer paid: a seller shortfall of $1.20 to $3.60
      PERFORM public.record_label_purchase(o.id, _tx, _ship + 120 * (i - 4), 'USPS', 'Ground Advantage', 'production');
    END IF;
    PERFORM public.sync_shipping_shortfall_case(o.id, 'production');
    IF i IN (5, 9) THEN                  -- dispute time already over: becomes an amount owed
      UPDATE public.shipping_shortfall_cases SET created_at = now() - interval '73 hours' WHERE order_id = o.id AND environment = 'production';
    ELSIF i IN (7, 8) THEN               -- the seller disputes
      PERFORM set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
      PERFORM set_config('request.jwt.claim.sub', _uid, true); PERFORM set_config('test.uid', _uid, true);
      BEGIN PERFORM public.dispute_shipping_shortfall(o.id, 'Team test: the weight entered matches the package, please review.', 'production');
      EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'order % could not be disputed (%): it stays an ordinary shortfall', i, SQLERRM; END;
      IF i = 8 THEN                      -- and the Owner decides PullBid Live pays part
        PERFORM set_config('request.jwt.claims', json_build_object('sub', _owner::text, 'role', 'authenticated')::text, true);
        PERFORM set_config('request.jwt.claim.sub', _owner::text, true); PERFORM set_config('test.uid', _owner::text, true);
        BEGIN PERFORM public.admin_decide_shipping_shortfall(o.id, 200, 'carrier_integration_error', 'Team test: PullBid Live pays $2.00 of this difference; the rest remains yours.', NULL, 'production');
        EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'order % could not be decided (%)', i, SQLERRM; END;
      END IF;
    END IF;
  END LOOP;
  PERFORM set_config('request.jwt.claims', '', true); PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('test.uid', '', true);
  _due := public.shipping_shortfall_debts_due();
  -- the real earnings release: recovers what is owed, keeps back what may still be disputed
  IF to_regprocedure('public.pickup_recover_debts_due()') IS NOT NULL THEN EXECUTE 'SELECT public.pickup_recover_debts_due()' INTO _rel; END IF;
  -- order 9: the carrier refunds a label whose shortfall was already recovered (an excessive deduction to correct)
  PERFORM public.record_label_refund('teamtest-9', 'teamtest-9-refund', 'SUCCESS');
  _due := public.shipping_shortfall_debts_due();
  IF to_regprocedure('public.pickup_recover_debts_due()') IS NOT NULL THEN EXECUTE 'SELECT public.pickup_recover_debts_due()' INTO _rel; END IF;
  RAISE NOTICE 'Shipping Reserve test records added for 12 orders. Last release: %', COALESCE(_rel::text, 'release step not installed');
END $seed$;
