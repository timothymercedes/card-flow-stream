# Store appearance (Storefront Customization Editor V2)

Owner document, Dec 11 2026. Status: **APPLIED LIVE** Dec 11 2026 as migration 0199 (Owner-approved, body identical to schema.sql).

Adds `store_appearance` (one record per store: published look + the owner's private draft) and three entry points:
`store_appearance_mine`, `store_appearance_save` (approved sellers only) and `store_appearance_public`
(published look of an approved store, never a draft). Browsers have no direct access to the records.
Replaces no existing function and changes no existing table or record.

The app never trusts what is stored: `normalizeAppearance` (src/lib/storeAppearance.ts) rebuilds a safe look on every read.

Rehearsal: `bash run.sh` (45 checks on the structure-only copy of the live database).
Switch off: `recovery.sql` closes the entry points and keeps every saved look; `recovery-undo.sql` reopens them.
