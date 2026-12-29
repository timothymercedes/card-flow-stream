# Following Stores — Keep Sold Items Visible & Label Flex Live

- **Status:** Prepared and rehearsed on an isolated local PostgreSQL database; **not applied to the shared live database** (awaiting explicit Owner approval).
- **What it changes:**
  - Adds `public.community_listing_sold(listings)` and `public.community_listing_feed_visible(listings)` (internal helpers, not callable by browsers).
  - Updates `public.community_activity_current(posts)` so sold public Marketplace/PB Store items stay visible in the Community Feed instead of disappearing, while private, demo, cancelled, reserved-unpaid, and expired-unsold items stay hidden.
  - Updates `public.following_stores_cards(uuid)` so sold items stay visible with `sold: true` on `new_arrivals`, `price_drop`, and `restock`, and public live Flex rooms appear with `flex: true`.
- **Rollback:** `rollback.sql` restores the exact live functions (verified against `live-hashes.txt`) and drops only the two new helper functions, touching zero records.
- **APPLIED LIVE** Dec 29 2026 as migration 0296 with owner approval (body identical to apply.sql); undo with rollback.sql, which removes no record.
