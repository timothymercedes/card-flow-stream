-- Undo for the candidate. Saved layouts are presentation choices only; members fall back to the default layout.
-- If members have already saved layouts, prefer leaving the table in place and switching the app back to
-- device storage instead of dropping it.
DROP TABLE IF EXISTS public.member_layout_preferences;
