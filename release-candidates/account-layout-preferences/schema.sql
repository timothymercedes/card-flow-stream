-- CANDIDATE — NOT APPLIED. Account-synchronized Appearance & Layout (Phase 2, requirement 4).
-- One row per member holding their own Home section order/visibility and navigation choices, so a layout
-- follows the member to every device. New table only: no existing table, policy or function changes.
CREATE TABLE public.member_layout_preferences (
  user_id uuid PRIMARY KEY,
  home jsonb NOT NULL DEFAULT '{}'::jsonb,
  navigation jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT member_layout_home_object CHECK (jsonb_typeof(home) = 'object' AND pg_column_size(home) <= 4096),
  CONSTRAINT member_layout_navigation_object CHECK (jsonb_typeof(navigation) = 'object' AND pg_column_size(navigation) <= 8192)
);
COMMENT ON TABLE public.member_layout_preferences IS 'A member''s own Home and navigation layout. Presentation only: it never grants access to anything.';

GRANT SELECT, INSERT, UPDATE, DELETE ON public.member_layout_preferences TO authenticated;
GRANT ALL ON public.member_layout_preferences TO service_role;

ALTER TABLE public.member_layout_preferences ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members read their own layout" ON public.member_layout_preferences
  FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY "Members create their own layout" ON public.member_layout_preferences
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY "Members change their own layout" ON public.member_layout_preferences
  FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY "Members reset their own layout" ON public.member_layout_preferences
  FOR DELETE TO authenticated USING (user_id = auth.uid());

CREATE TRIGGER member_layout_preferences_updated_at BEFORE UPDATE ON public.member_layout_preferences
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
