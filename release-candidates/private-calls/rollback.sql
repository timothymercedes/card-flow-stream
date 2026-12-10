-- Rehearsal only (removes the tables and their records). In production use recovery.sql.
DO $$ DECLARE f text; BEGIN
  FOR f IN SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.proname ~ '^(_?private_calls?_|owner_set_private_call_settings$|staff_(restrict_private_calls|lift_private_call_restriction|review_private_call_report)$)'
        AND p.proname NOT IN ('private_call_ids','private_call_open_ids','private_call_immutable') LOOP
    EXECUTE 'DROP FUNCTION ' || f || ' CASCADE';
  END LOOP;
END $$;
DROP TABLE IF EXISTS public.private_call_reports, public.private_call_events, public.private_call_restrictions, public.private_call_cooldowns,
  public.private_call_participants, public.private_calls, public.private_call_prefs, public.private_call_settings_history, public.private_call_settings CASCADE;
DROP FUNCTION IF EXISTS public.private_call_ids(); DROP FUNCTION IF EXISTS public.private_call_open_ids(); DROP FUNCTION IF EXISTS public.private_call_immutable();
