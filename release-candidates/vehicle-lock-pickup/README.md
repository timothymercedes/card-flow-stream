# Local pickup wording correction

Status: APPLIED LIVE on Dec 22 2026 with explicit Owner approval as migration 0280_vehicle_lock_pickup_wording. Applied SQL is byte-identical to schema.sql. Nothing was published in this turn; the listing-screen correction awaits approved publication.

The listing-screen rule and this replacement classifier ignore fulfillment phrases such as “local pickup”, “in-person pickup”, “pickup available” and “pickup in Buffalo” only when matching vehicle nouns. Actual pickup trucks, other vehicles, VIN evidence and Automotive vehicle details stay restricted. The Local Pickup program is not enabled.

`schema.sql` replaces only `listing_reads_as_vehicle(text,text,text,jsonb)`. It changes no records, settings, permissions, tables or triggers. All existing listing, order, bid, offer, cart, promotion, Live and Vault guards continue to call the same function.

Verification on Dec 22 2026: 128/128 isolated PostgreSQL checks passed. The original vehicle-lock rehearsal and its shared examples were reused, with 18 added fulfillment/vehicle regression cases. The rehearsal proves rollback restores the exact live definition hash `8bd9b8a787d4d5894b7eb046a4aa016c`, keeps records, and can reapply the correction. No external cost or production mutation occurred.

Run `bash release-candidates/vehicle-lock-pickup/run.sh`. It uses a temporary local PostgreSQL and the existing structure-only snapshot; it never connects to the shared database.

Live preflight matched the original function hash above. Live verification after application: 21/21 read-only classification checks passed, including all 18 new fulfillment cases, structured vehicle details and an automotive part. Function permissions stayed identical, SECURITY INVOKER stayed unchanged, all eight existing guards stayed enabled, and both vehicle sales and Local Pickup remained off. New live definition hash: `73ee528948a2011cd199447d7b54628c`. No customer records, settings, permissions or triggers were changed.

Use rollback.sql only to restore the former classifier; it deletes no records or guards. Before restoring, verify the current definition still matches the new live hash above so later changes are not overwritten. Do not publish automatically.