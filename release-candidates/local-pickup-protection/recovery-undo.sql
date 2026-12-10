-- Reopens the entry points for the trusted server only. Does not switch the programme back on; the Owner does that in settings.
DO $do$ DECLARE f record; BEGIN
  FOR f IN SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prokind = 'f' AND p.prorettype <> 'trigger'::regtype
      AND (p.proname LIKE 'pickup\_%' OR p.proname LIKE 'compensation\_%' OR p.proname LIKE 'verification\_fund\_%' OR p.proname LIKE 'seller\_debt\_%'
        OR p.proname IN ('set_pickup_protection_settings','recover_seller_debt','seller_withdrawal_allowed','assess_seller_verification_fee','confirm_pickup_handoff','register_pickup_order')) LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
  END LOOP;
END $do$;
