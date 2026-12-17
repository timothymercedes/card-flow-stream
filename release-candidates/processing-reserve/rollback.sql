-- REHEARSAL ONLY: removes the reserve. Refuses once any line exists, because the history is permanent.
DO $$ BEGIN IF EXISTS (SELECT 1 FROM public.processing_reserve_ledger) THEN RAISE EXCEPTION 'Processing Reserve records exist; use recovery.sql'; END IF; END $$;
DROP FUNCTION public.owner_processing_reserve_position(text), public.owner_processing_reserve_adjust(text, bigint, text, uuid), public.owner_processing_reserve_fund(text, bigint, text, uuid),
  public.processing_reserve_record(text, text, bigint, text, uuid, text, text, text, timestamptz, text);
DROP TABLE public.processing_reserve_ledger;
DROP FUNCTION public.processing_reserve_ledger_locked();
