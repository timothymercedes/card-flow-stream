# Active-show-only Live payments — review candidate

Owner approved the rule Dec 25 2026. Marketplace/Vault windows are unchanged.

- No new payment after official End Live. Paused show without an official end remains open.
- Claim and expiry lock the show before the order. Processing/paid/authorized states are preserved; a recent pre-end attempt waits for reconciliation, not new payments.
- Provider uncertainty never releases inventory. Repeated same-title inventory matches fail closed.
- No orders, evidence, accounting or payment history is deleted.
- The app prefers the versioned atomic claim. Only confirmed function-not-found permits the deployed v1 claim with before/after active-show checks; any other error refuses charging. Full End-vs-charge atomicity requires applying this candidate.
- Rehearse with run.sh in a throwaway local database. The shared database is never contacted.
- Applying this specific package, enabling expiry and publication remain separate Owner approvals. Do not apply the older offer-payment-windows Live portion.
- recovery.sql refuses new claims and keeps all records. Provider reconciliation stays available.

## Evidence Dec 25 2026
15 isolated checks passed, including byte-definition baseline, exact official end, member lockout, wrong buyer, paid/processing protection, replay and all 8 fixture records preserved. No shared database change or provider payment was performed. Full concurrent provider/end-of-show testing remains pending in the authorized isolated team environment.

## Applied
Owner approved Dec 25 2026 20:57 UTC. Applied to the shared database as drizzle/migrations/0287_live_active_show_payment.sql, byte-identical to schema.sql. Expiry sweep activation and publication remain separate.
