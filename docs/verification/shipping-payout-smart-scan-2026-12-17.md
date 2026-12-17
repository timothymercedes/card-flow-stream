# Shipping, payout and Smart Scan completion — verification record (Dec 17 2026, 12:32–13:20 UTC)

Environment: main project (preview, shared production data read-only). No database change, no payment, payout, label or delivery change. Team Testing (where PB-001002 lives) was read as code only; its data cannot be read from this project.
Levels: Owner-verified (physical), code-read, automated test, on screen.

## Owner-verified physical evidence (Dec 16, Team Testing, order PB-001002)
USPS parcel delivered; seller and buyer orders changed to Delivered without manual action; delivery notices at 11:35:08 AM; completed-delivery counter increased; verification photo still opens; review form available to the buyer. This is genuine physical shipment evidence, not a simulation.

## Results by requirement
| # | Requirement | Result | Level |
|---|---|---|---|
| 1 | $0 available after four hours | Not confirmed. By the rules an order with a hold counts wholly as "On hold" and names its reason; without a hold the Starter tier releases 10% ($0.89 of $8.91) and keeps the rest pending. No hold was bypassed. | code-read |
| 2 | $9.50 vs $8.91 | Corrected. The Seller Hub order card computed sale minus 5% and ignored the $0.59 card processing. $10.00 − $0.50 commission − $0.59 processing = $8.91, the stored seller amount Sales & Wallet already used. | automated test |
| 2 | $0.50 reconciliation warning | Improved, cause not identified. The warning compared totals and blamed "an older test fixture"; it now lists each order whose stored seller amount differs from its parts, with the figures. No record changed. | automated test |
| 3 | Smart Scan status | Corrected. The line was fixed wording. It now shows preparation evidence and the carrier stage separately; "Delivered" needs the carrier's confirmation. | automated test |
| 4 | Smart Scan photo quality | Cause found, not changed. The scan is a close-up of the label, so the buyer copy is a coarse mosaic of the whole frame plus a black box over the barcode, and the database refuses any buyer copy that keeps detail. A clear photo needs a second, wider photo and a database update. Waiting on the Owner. | code-read |
| 5 | Duplicate delivery notice | Corrected. Two steps told the buyer about the same scan: the order's status step and the carrier step. The carrier step now skips the buyer's in-app notice when the status step already sent it within ten minutes; other tracking events and the seller's notice are unchanged. | automated test |
| 6 | Seller Hub payout button | Built. Earnings card with total, available, pending, on hold, Request Payout and Payout History; one shared withdrawal step with Sales & Wallet. | on screen (Owner account, $0.00 figures, desktop + phone); a request was not sent |
| 7 | Financial transparency | Built. Each held order shows the reason, expected release and what the seller must do; countdowns show the release date and time; release rules are listed. | on screen (rules); held-order rows by automated test only |
| 8 | Seller reviews | Partly verified. Form appears for delivered orders; one review per order and buyer is enforced by a unique database index; the store shows reviews and the average. Not submitted on screen. Finding: the database rule checks the order is the buyer's own but not that it was delivered. | code-read |

## Launch readiness
Official tracker (Team Testing copy, read Dec 17): 79 checks — 67 passed, 5 partial, 4 blocked, 2 not tested, 1 failed. **67/79 (84.8%), 9/18 systems. Unchanged.**
- Genuine delivery adds physical evidence to `p5-real-labels` (already passed Dec 14) and replaces the simulated scans behind `p5-inapp` for status change and notices. Neither is a new pass.
- `p4-auto-payouts` stays failed: release after four hours was not observed (funds show as unavailable), no provider-confirmed bank payout, production accounts still pay out automatically.
- Simulated or sandbox-only money evidence (test payments, test transfers, test bank payouts) stays labelled as such; only the label purchase, carrier scans and delivery are physical.

## Outstanding
1. Owner reads the hold reason for PB-001002 in Sales & Wallet (Team Testing) and, if it is a review hold, an authorized reviewer decides it.
2. Owner's choice for the buyer photo, then a rehearsed database update and device tests (desktop, phone browser, app).
3. Owner approval to require delivery before a review in the database.
4. These changes exist in this project only; Team Testing needs the same changes before the Owner can see them there.
5. Not done: a real second delivery to confirm one notice per scan; a review submitted on screen.
