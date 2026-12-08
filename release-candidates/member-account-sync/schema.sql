-- APPLIED Dec 8 2026 as drizzle/migrations/0144 (this file is the reviewed copy). Account synchronization for member preferences and private saves
-- (Phase 2 requirements 2, 3, 4, 5, 12, 16). Replaces the earlier account-layout-preferences candidate.
-- Two new tables only: no existing table, policy, function or record changes.

-- 1. One row per member and kind: the member's own layout and private history, followed to every device.
CREATE TABLE public.member_synced_state (
  user_id uuid NOT NULL,
  kind text NOT NULL,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, kind),
  CONSTRAINT member_synced_state_kind CHECK (kind IN ('home_layout', 'nav_layout', 'saved_collections', 'recent_searches', 'activity')),
  CONSTRAINT member_synced_state_shape CHECK (jsonb_typeof(payload) IN ('object', 'array')),
  CONSTRAINT member_synced_state_size CHECK (pg_column_size(payload) <= 65536)
);
COMMENT ON TABLE public.member_synced_state IS 'A member''s own layout choices, private collections, recent searches and viewing history. Private to the member; grants access to nothing.';

GRANT SELECT, INSERT, UPDATE, DELETE ON public.member_synced_state TO authenticated;
GRANT ALL ON public.member_synced_state TO service_role;
ALTER TABLE public.member_synced_state ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read their own synced state" ON public.member_synced_state
  FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY "Members create their own synced state" ON public.member_synced_state
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY "Members change their own synced state" ON public.member_synced_state
  FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY "Members erase their own synced state" ON public.member_synced_state
  FOR DELETE TO authenticated USING (user_id = auth.uid());
CREATE TRIGGER member_synced_state_updated_at BEFORE UPDATE ON public.member_synced_state
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2. Private bookmarks for the divisions that had none (Marketplace hearts, show bookmarks and saved searches
--    keep their existing tables). Only the item's id is kept: what a member may SEE is still decided by each
--    division's own read rules when the Saved Center loads the item, so a bookmark never reveals private content.
CREATE TABLE public.member_saved_items (
  user_id uuid NOT NULL,
  source text NOT NULL,
  item_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, source, item_id),
  CONSTRAINT member_saved_items_source CHECK (source IN ('hub', 'bazaar', 'vault', 'trade', 'post', 'reel')),
  CONSTRAINT member_saved_items_id CHECK (item_id ~ '^[A-Za-z0-9-]{1,80}$')
);
COMMENT ON TABLE public.member_saved_items IS 'A member''s private bookmarks. Not a reaction: nobody else can read or count them.';
CREATE INDEX member_saved_items_recent ON public.member_saved_items (user_id, source, created_at DESC);

GRANT SELECT, INSERT, DELETE ON public.member_saved_items TO authenticated;
GRANT ALL ON public.member_saved_items TO service_role;
ALTER TABLE public.member_saved_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read their own saved items" ON public.member_saved_items
  FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY "Members save for themselves" ON public.member_saved_items
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY "Members remove their own saved items" ON public.member_saved_items
  FOR DELETE TO authenticated USING (user_id = auth.uid());

-- At most 500 bookmarks per member and division, so one account cannot fill the table.
CREATE FUNCTION public.member_saved_items_limit() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF (SELECT count(*) FROM public.member_saved_items WHERE user_id = NEW.user_id AND source = NEW.source) >= 500 THEN
    RAISE EXCEPTION 'Saved item limit reached' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER member_saved_items_limit BEFORE INSERT ON public.member_saved_items
  FOR EACH ROW EXECUTE FUNCTION public.member_saved_items_limit();
