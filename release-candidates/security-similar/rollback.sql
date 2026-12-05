-- Restores the rules exactly as read from the live database on Dec 5 2026.
DROP TRIGGER IF EXISTS a0_live_streams_require_approved_seller ON public.live_streams;
DROP FUNCTION IF EXISTS public.live_streams_require_approved_seller();
DROP POLICY IF EXISTS "reward defs owner insert" ON public.reward_definitions;
DROP POLICY IF EXISTS "reward defs owner update" ON public.reward_definitions;
DROP POLICY IF EXISTS "reward defs owner delete" ON public.reward_definitions;
DROP POLICY IF EXISTS "reward defs admin insert" ON public.reward_definitions;
DROP POLICY IF EXISTS "reward defs admin update" ON public.reward_definitions;
DROP POLICY IF EXISTS "reward defs admin delete" ON public.reward_definitions;
CREATE POLICY "reward defs admin insert" ON public.reward_definitions FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "reward defs admin update" ON public.reward_definitions FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "reward defs admin delete" ON public.reward_definitions FOR DELETE TO authenticated USING (public.has_role(auth.uid(), 'admin'));
DROP POLICY IF EXISTS "owner edits boost settings" ON public.listing_boost_settings;
DROP POLICY IF EXISTS "staff edit boost settings" ON public.listing_boost_settings;
CREATE POLICY "staff edit boost settings" ON public.listing_boost_settings FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'owner') OR public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'owner') OR public.has_role(auth.uid(), 'admin'));
