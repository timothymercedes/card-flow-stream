DO $$ BEGIN
  IF to_regprocedure('public.cancel_unstarted_stream(uuid)') IS NULL THEN
    RAISE EXCEPTION 'preflight: apply settlement_fixes_v1_4_safe_cancel.sql first';
  END IF;
END $$;
REVOKE DELETE ON public.live_streams FROM authenticated;
