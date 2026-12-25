# Offer and payment windows — Owner decisions Dec 25 2026

**Prepared and rehearsed only. Nothing is applied to the shared live database.**

## Rules covered

- Marketplace counteroffers: the sender chooses 1, 2, 6, 12 or 24 hours. Every counteroffer starts a fresh window; the three-buyer-counteroffer limit stays.
- Vault counteroffers: the same five choices and a fresh window for every counteroffer.
- Accepted Marketplace and Vault offers: 3 hours to pay (previously 30 minutes).
- Unpaid live-auction wins: 3 hours after the show ends (previously 30 minutes), behind the existing release switch and card-processor all-clear.

## Files

- `schema.sql`: complete additive candidate. New duration arguments are overloads; old entry points remain as compatibility wrappers and cannot reintroduce a 30-minute counteroffer window.
- `live.sql`: only the live-win portion, used by the separate live-win rehearsal.
- `rollback.sql`: rehearsal switch-off; restores the previous function definitions and removes only the new overloads. It does not delete offers, orders, history or notices.
- `scenarios-offers.sql`, `scenarios-live.sql`: isolated checks.
- `run.sh`: builds throwaway local PostgreSQL databases from the structure-only snapshot, applies the package twice, runs the scenarios, and checks rollback. It never contacts the shared database.

## Last rehearsal

Dec 25 2026: **41 checks passed** (20 Marketplace/Vault, 15 live-win). No production migration, publication, payment or supplier action was performed.

Applying the database change, scheduling expiry work and publishing remain separate Owner approvals.

## Superseded Live portion (Dec 25 2026 20:28 UTC)
The Live three-hour window was rejected by the later Owner-approved Seller Hub brief. schema.sql and rollback.sql now contain Marketplace/Vault changes only; run.sh tests those only. live.sql refuses execution. Use ../live-active-payment for the independent active-show-only rule. The earlier 41-check evidence is historical, not evidence for this revised package.

## Applied
Owner approved Dec 25 2026 20:57 UTC. Marketplace/Vault schema.sql applied as drizzle/migrations/0288_offer_payment_windows.sql after the six live hashes matched. Publication remains separate.
