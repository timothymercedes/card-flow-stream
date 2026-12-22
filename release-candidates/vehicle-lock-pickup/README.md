# Local pickup wording correction

Status: prepared and rehearsed; NOT APPLIED LIVE. Owner approval is required before changing the shared database.

The listing-screen rule and this replacement classifier ignore fulfillment phrases such as “local pickup”, “in-person pickup”, “pickup available” and “pickup in Buffalo” only when matching vehicle nouns. Actual pickup trucks, other vehicles, VIN evidence and Automotive vehicle details stay restricted. The Local Pickup program is not enabled.

`schema.sql` replaces only `listing_reads_as_vehicle(text,text,text,jsonb)`. It changes no records, settings, permissions, tables or triggers. All existing listing, order, bid, offer, cart, promotion, Live and Vault guards continue to call the same function.

Verification on Dec 22 2026: 128/128 isolated PostgreSQL checks passed. The original vehicle-lock rehearsal and its shared examples were reused, with 18 added fulfillment/vehicle regression cases. The rehearsal proves rollback restores the exact live definition hash `8bd9b8a787d4d5894b7eb046a4aa016c`, keeps records, and can reapply the correction. No external cost or production mutation occurred.

Run `bash release-candidates/vehicle-lock-pickup/run.sh`. It uses a temporary local PostgreSQL and the existing structure-only snapshot; it never connects to the shared database.

Before approved application, recheck the live function definition against the hash above. If it differs, stop and update the rehearsal/rollback from the actual live definition. Apply schema.sql byte-for-byte and verify the new shared examples plus unchanged grants, triggers and vehicle switch. Use rollback.sql only to restore the former classifier; it deletes no records or guards. Do not publish automatically.