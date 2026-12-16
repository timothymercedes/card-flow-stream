-- REHEARSAL ONLY. Removes the package. Refuses when any sending record exists (use recovery.sql on the app).
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.payout_executions) OR EXISTS (SELECT 1 FROM public.payout_execution_events) THEN
    RAISE EXCEPTION 'Sending records exist; this rollback is for rehearsals only. Use recovery.sql.';
  END IF;
END $$;
DROP FUNCTION IF EXISTS public.withdrawal_note_hold(uuid, uuid, text, boolean);
DROP FUNCTION IF EXISTS public.withdrawal_reconciliation_report();
DROP FUNCTION IF EXISTS public.withdrawal_due(integer);
DROP FUNCTION IF EXISTS public.withdrawal_apply_provider_state(uuid, text, text, integer, text, text, boolean, text, text);
DROP FUNCTION IF EXISTS public.withdrawal_refused(uuid, text, text);
DROP FUNCTION IF EXISTS public.withdrawal_uncertain(uuid, text, text);
DROP FUNCTION IF EXISTS public.withdrawal_begin(uuid, text, text, text, text, text, text);
DROP FUNCTION IF EXISTS public.withdrawal_tell_seller(uuid, text);
DROP FUNCTION IF EXISTS public.withdrawal_log(uuid, uuid, text, text, text, jsonb, boolean);
DROP TABLE IF EXISTS public.payout_execution_events;
DROP TABLE IF EXISTS public.payout_executions;
DROP FUNCTION IF EXISTS public.payout_executions_guard();
DROP FUNCTION IF EXISTS public.payout_execution_events_permanent();
