# Seller agreements version 1.1

Owner decision, Dec 18 2026 03:35 UTC. Not applied to the shared database.

- The app asks every seller whose recorded version is not 1.1 to accept once (SELLER_AGREEMENT_VERSION in src/lib/legal.ts). It shows the payout summary and links to both full agreements, and records two acceptance rows (seller_agreement and seller_host_agreement, version 1.1) with date, time and seller.
- `apply.sql` makes the database refuse a new listing or a sale show until 1.1 is accepted, using the checks that already exist, and sends each affected seller one notice. Run it when version 1.1 is published.
- Nothing else changes: seller approval, identity verification, payout accounts, orders, withdrawals, support and earlier acceptance records.
- Undo: `rollback.sql` (removes no record).
- Rehearsal: `bash run.sh`, 12 checks.

Known limit: listings that are already on sale stay on sale and can still be bought before the seller accepts.
