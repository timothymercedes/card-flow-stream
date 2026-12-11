-- REHEARSAL ONLY. Removes everything and is refused once any real record exists. Production uses recovery.sql.
DO $do$ BEGIN
  IF EXISTS (SELECT 1 FROM public.order_pickup_details) OR EXISTS (SELECT 1 FROM public.compensation_ledger) OR EXISTS (SELECT 1 FROM public.seller_debts)
     OR EXISTS (SELECT 1 FROM public.verification_fund_ledger) THEN
    IF current_setting('rehearsal.allow_destroy', true) IS DISTINCT FROM 'yes' THEN RAISE EXCEPTION 'records exist: use recovery.sql, never rollback.sql'; END IF;
  END IF;
END $do$;
DO $do$ DECLARE f record; BEGIN
  FOR f IN SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND (p.proname LIKE 'pickup\_%' OR p.proname LIKE 'compensation\_%' OR p.proname LIKE 'verification\_fund\_%' OR p.proname LIKE 'seller\_debt\_%'
        OR p.proname IN ('set_pickup_protection_settings','recover_seller_debt','seller_withdrawal_allowed','assess_seller_verification_fee'))
      AND p.proname <> 'pickup_handoff_status' LOOP
    EXECUTE format('DROP FUNCTION IF EXISTS %s CASCADE', f.sig);
  END LOOP;
END $do$;
DROP TABLE IF EXISTS public.pickup_safety_checkins, public.pickup_tax_ledger, public.pickup_checkout_refunds, public.pickup_checkouts, public.pickup_notices_sent, public.pickup_area_lookup, public.order_pickup_places, public.listing_pickup_options, public.pickup_places, public.pickup_reschedule_grants, public.pickup_identity_events, public.pickup_identity_status, public.order_pickup_cases, public.order_pickup_events, public.order_pickup_appointments, public.order_pickup_details,
  public.pickup_suspensions, public.pickup_strikes, public.seller_verification_fees, public.seller_debt_recoveries, public.seller_debts,
  public.pickup_penalty_collections, public.pickup_penalties, public.verification_fund_ledger, public.compensation_prefs,
  public.compensation_reservations, public.compensation_ledger, public.pickup_protection_settings_history, public.pickup_protection_settings CASCADE;
ALTER TABLE public.order_pickup_handoffs DROP COLUMN IF EXISTS accepted_at, DROP COLUMN IF EXISTS code_expires_at;
-- then re-run release-candidates/local-pickup/schema.sql to restore the three live steps exactly (run.sh does and checks the hashes).
-- and re-run base-assert-payout.sql to restore the live withdrawal rule (run.sh does and checks its hash).
