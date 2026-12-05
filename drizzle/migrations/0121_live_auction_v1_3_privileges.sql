DO $$ BEGIN
  IF to_regclass('public.live_streams') IS NULL OR to_regclass('public.live_bids') IS NULL THEN
    RAISE EXCEPTION 'preflight: live_streams/live_bids not found';
  END IF;
END $$;
REVOKE TRUNCATE ON public.live_streams, public.live_bids FROM anon, authenticated;
REVOKE DELETE ON public.live_streams FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.live_bids FROM anon;
