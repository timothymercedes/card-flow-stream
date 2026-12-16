-- Rehearsal only: allowed while no application and no founder exists. Production switch-off is recovery.sql, which keeps every record.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.founder_applications) OR EXISTS (SELECT 1 FROM public.founders) THEN RAISE EXCEPTION 'records exist: use recovery.sql instead'; END IF;
END $$;
