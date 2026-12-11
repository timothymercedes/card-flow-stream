# Temporary Automotive Vehicle Lock

Owner directive, Dec 11 2026. Status: **APPLIED LIVE** Dec 11 2026 as migration 0198 (Owner-approved, body identical to schema.sql). Verified live: eight guards enabled, switch off, no history rows, no existing listing held.

What it adds (replaces no existing function, deletes nothing, changes no existing record):
- `vehicle_marketplace_control` — one Owner-only switch, off by default — and its permanent history.
- `listing_reads_as_vehicle` — the rule for "complete vehicle": vehicle subcategory or vehicle details inside
  Automotive, or vehicle wording in any department. Replicas, toys and named parts are never vehicles.
- `a00_vehicle_lock` guards: listings (create/edit), bids, offers, cart entries, new orders, promotions,
  live-show queue items, and Vault items opened to offers or trades.
- `owner_set_vehicle_marketplace` — Owner only, written reason, and the typed phrase `ACTIVATE VEHICLES` to open.

Existing records are preserved: an earlier vehicle listing can be hidden or closed (not reopened or changed) and
existing orders are untouched, so obligations can still be shipped, refunded or disputed.

Live check Dec 11 2026: no vehicle listings, orders, queue items, Vault items or automotive shows exist.

Rehearsal: `bash run.sh` (107 checks, on the structure-only copy of the live database). `cases.tsv` is the shared
list of examples that both the database rule and `src/lib/vehicleLock.ts` must answer identically.

Undo: `recovery.sql` removes the guards only and keeps the switch, history and every record; `recovery-undo.sql`
puts them back.
