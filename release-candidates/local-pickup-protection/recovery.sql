-- PRODUCTION SWITCH-OFF. Keeps every record. Turns the programme off and closes every entry point.
-- Reverse with recovery-undo.sql.
UPDATE public.pickup_protection_settings SET enabled = false, updated_at = now();
DO $do$ DECLARE f record; BEGIN
  FOR f IN SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prokind = 'f' AND p.prorettype <> 'trigger'::regtype
      AND (p.proname LIKE 'pickup\_%' OR p.proname LIKE 'compensation\_%' OR p.proname LIKE 'verification\_fund\_%' OR p.proname LIKE 'seller\_debt\_%'
        OR p.proname IN ('set_pickup_protection_settings','recover_seller_debt','seller_withdrawal_allowed','assess_seller_verification_fee','confirm_pickup_handoff','register_pickup_order')) LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role', f.sig);
  END LOOP;
END $do$;
