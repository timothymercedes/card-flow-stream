-- Tour Guide choices follow the member's account (Owner directive, Dec 20 2026): the existing account-saved
-- preferences table accepts one more kind, "tours". Nothing else about the table, its rows or its rules changes.
ALTER TABLE public.member_synced_state DROP CONSTRAINT IF EXISTS member_synced_state_kind,
  ADD CONSTRAINT member_synced_state_kind CHECK (kind = ANY (ARRAY['home_layout'::text, 'nav_layout'::text, 'saved_collections'::text, 'recent_searches'::text, 'activity'::text, 'appearance'::text, 'mgmt_shortcuts'::text, 'tours'::text]));
