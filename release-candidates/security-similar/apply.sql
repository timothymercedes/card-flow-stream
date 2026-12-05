-- Candidate only (NOT applied). Three gaps of the same kind as migration 0134; safe to run twice.
-- 1) Sale live shows need an approved seller, enforced in the database (the Sell page check alone can be bypassed).
--    Flex shows (mode and stream_type both 'show_off'), existing sale shows, recurring-show copies and server jobs are unchanged.
CREATE OR REPLACE FUNCTION public.live_streams_require_approved_seller() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF; -- server-side jobs keep working
  IF pg_trigger_depth() > 1 THEN RETURN NEW; END IF; -- next occurrence of an existing recurring show
  IF NEW.mode = 'show_off' AND NEW.stream_type = 'show_off' THEN RETURN NEW; END IF; -- Flex is open to members
  IF TG_OP = 'UPDATE' AND NOT (OLD.mode = 'show_off' AND OLD.stream_type = 'show_off') THEN
    RETURN NEW; -- already a sale show: running, pausing or ending it is unchanged
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = NEW.seller_id AND p.seller_status = 'approved') THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'Seller approval is required before starting a sale show' USING ERRCODE = '42501';
END $$;
REVOKE ALL ON FUNCTION public.live_streams_require_approved_seller() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS a0_live_streams_require_approved_seller ON public.live_streams;
CREATE TRIGGER a0_live_streams_require_approved_seller BEFORE INSERT OR UPDATE ON public.live_streams
  FOR EACH ROW EXECUTE FUNCTION public.live_streams_require_approved_seller();

-- 2) Reward definitions: only the website owner changes them; administrators keep read access.
DROP POLICY IF EXISTS "reward defs admin insert" ON public.reward_definitions;
DROP POLICY IF EXISTS "reward defs admin update" ON public.reward_definitions;
DROP POLICY IF EXISTS "reward defs admin delete" ON public.reward_definitions;
DROP POLICY IF EXISTS "reward defs owner insert" ON public.reward_definitions;
DROP POLICY IF EXISTS "reward defs owner update" ON public.reward_definitions;
DROP POLICY IF EXISTS "reward defs owner delete" ON public.reward_definitions;
CREATE POLICY "reward defs owner insert" ON public.reward_definitions FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(), 'owner'));
CREATE POLICY "reward defs owner update" ON public.reward_definitions FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'owner')) WITH CHECK (public.has_role(auth.uid(), 'owner'));
CREATE POLICY "reward defs owner delete" ON public.reward_definitions FOR DELETE TO authenticated USING (public.has_role(auth.uid(), 'owner'));

-- 3) Listing boost settings: only the website owner changes prices and free allowances; reading is unchanged.
DROP POLICY IF EXISTS "staff edit boost settings" ON public.listing_boost_settings;
DROP POLICY IF EXISTS "owner edits boost settings" ON public.listing_boost_settings;
CREATE POLICY "owner edits boost settings" ON public.listing_boost_settings FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'owner')) WITH CHECK (public.has_role(auth.uid(), 'owner'));
