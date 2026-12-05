-- Undo apply.sql: certificate permissions and rules return to their Dec 5 2026 state.
DROP TRIGGER IF EXISTS graded_cards_ownership_guard ON public.graded_cards;
DROP FUNCTION IF EXISTS public.graded_cards_ownership_guard();
GRANT SELECT, INSERT, UPDATE, DELETE ON public.graded_cards TO anon, authenticated;
DROP POLICY IF EXISTS "graded cards owner insert" ON public.graded_cards;
CREATE POLICY "graded cards owner insert" ON public.graded_cards FOR INSERT WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "graded cards owner update" ON public.graded_cards;
CREATE POLICY "graded cards owner update" ON public.graded_cards FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
