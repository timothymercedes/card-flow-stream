# Seller agreements version 1.1

Owner decisions, Dec 18 2026 03:35 and 03:53 UTC. APPLIED LIVE Dec 18 2026 04:46 UTC as migration 0263 with the Owner's approval (body identical to apply.sql).

- The app asks every seller whose recorded version is not 1.1 to accept once (SELLER_AGREEMENT_VERSION in src/lib/legal.ts). It shows the payout summary and links to both full agreements, and records two acceptance rows (seller_agreement and seller_host_agreement, version 1.1) with date, time and seller.
- `apply.sql` makes the database refuse a new listing or a sale show until 1.1 is accepted, using the checks that already exist, and sends each affected seller one notice. Run it when version 1.1 is published.
- Nothing else changes: seller approval, identity verification, payout accounts, orders, withdrawals, support and earlier acceptance records.
- Undo: `rollback.sql` (removes no record).
- Rehearsal: `bash run.sh`, 33 checks (12 for acceptance, 21 for the pause).

## Pause on existing listings (Owner decision, Dec 18 2026 03:53 UTC)
Until a seller accepts 1.1, the database refuses NEW purchases (Buy Now, Add to Cart, Local Pickup), bids and offers on
their Marketplace listings, and refuses turning an open offer into a sale. It adds three checks
(`a01_seller_agreement_pause` on orders, listing_bids and offers) and two read steps; it replaces no existing step.
- Kept exactly as they are: every listing with its price, photographs, description and stock. Nothing is stored per listing, so accepting 1.1 returns all of them to sale at once with no staff step.
- Not paused: paying an order that already exists, the order for an offer accepted or an auction won before the pause, shipping, disputes, refunds, withdrawals, support, company retail (PB Hub), PB Bazaar and live-show orders.
- One notice per seller, sent directly (not through notice preferences, so it cannot be silently skipped), never repeated when the step is run again. Acceptance records stay one per seller, document and version.
- The listing page asks `listing_sales_paused` and shows a notice instead of the buying buttons; before this change is applied that question has no answer and the page behaves as today.
- Consequences to know: an auction keeps its timer during the pause, so it can end with the bids it already had; open offers can expire while the seller has not accepted; an unpaid order already in a buyer's cart can still be paid.
