-- REVIEW CANDIDATE ONLY. Not a migration; never applied automatically and never imported by application code.
-- PB Trade negotiation privacy in the database itself (owner rule, Dec 8 2026): a member never receives the
-- other member's valuations, and no value comparison can be computed from trade records.
-- Today (read-only check, Dec 8 2026) both trade participants, and staff, hold the right to read
-- trade_items.card_value, a snapshot of each card's market value taken when the trade is proposed; signed-out
-- visitors also hold a table-wide read right (the row rules give them no rows). After this, a browser can read
-- only the descriptive columns. The snapshot keeps being written by trade_create (a definer function) and stays
-- readable to server code only. Candidate 01 separately hides the valuation columns of vault_cards.
-- No row is changed and no column is removed.
REVOKE SELECT ON public.trade_items FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, trade_id, owner_side, owner_id, vault_card_id, card_name, card_image_url, created_at)
  ON public.trade_items TO authenticated;
