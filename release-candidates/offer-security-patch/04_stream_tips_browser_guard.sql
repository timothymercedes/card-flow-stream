-- REVIEW CANDIDATE ONLY. Not a migration; never applied automatically and never imported by application code.
-- EMERGENCY SECURITY PATCH, part 4 of 5: Live tips ("shoutouts"). Found in the wider permission review;
-- independent of the other parts and can be approved or declined separately.
--
-- What is open on the live site today (read-only check, Dec 8 2026): "Buyers create own tips" and "Buyers
-- update own tips" let a signed-in browser create a tip record already marked paid, for any amount, or mark
-- its own unpaid tip as paid and change its amount or the host's share — with no card payment. The host's
-- live dashboard lists these records. No screen writes tips from a browser: every real tip is recorded by the
-- server when the payment is started and marked paid only by the signed payment notice.
-- After this a browser cannot write tip records at all. Sending a tip, paying it and seeing it are unchanged.
CREATE OR REPLACE FUNCTION public.stream_tips_browser_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    RAISE EXCEPTION 'Tips are recorded when they are paid; tip records cannot be written directly' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.stream_tips_browser_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS a_stream_tips_browser_guard ON public.stream_tips;
CREATE TRIGGER a_stream_tips_browser_guard BEFORE INSERT OR UPDATE ON public.stream_tips FOR EACH ROW EXECUTE FUNCTION public.stream_tips_browser_guard();
