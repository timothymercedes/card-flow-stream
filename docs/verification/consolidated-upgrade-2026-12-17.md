# Consolidated business, financial, legal and platform upgrade — verification record (Dec 17 2026, 15:06–15:25 UTC)

Environment: main project preview (shared production database, read-only except nothing was written). No database change, payment, payout, label, supplier order, publication or merge. Team Testing is a separate project whose data cannot be read from here.

## Owner-verified (manual, reported by the Owner Dec 17 2026)
- The personal staff access code works. Recorded as an actual Owner test. It is one of the four conditions of tracker row `p6-scan` (the others: publish the two fixes, a clean advanced rescan, the Owner's decision on two warnings), so the row stays Partial.
- NOT yet verified by anyone: submitting the business reason and seeing the opened private profile with its photos; Moderator and Support on screen.

## Section 7 — staff privilege separation (prepared, NOT applied)
release-candidates/staff-privilege-separation: apply.sql, rollback.sql (exact restore, removes no record), run.sh, rehearsal-output.txt — 31 checks pass on a private copy that recreates the live rules and the live access step (read from the live database today).
- Owner, Admin, Moderator, Support with the code unlocked on the regular site: same answers as a member for member records, and for posts and Stories of deactivated accounts.
- Owner and Admin in the Staff Portal with the code: full access kept. The portal mark without the code, or sent by a member: nothing.
- Opening a private profile (all four roles) or any restricted section without the code: refused in the database step and recorded; with the code: granted. Role limits and the reason rule unchanged.
- App side already in place and harmless before approval: seven staff screens mark their member lookups as Staff Portal requests.
- Known effect to plan for: the published site's staff screens do not send the mark yet, so the change must be applied together with publication, or staff screens there lose member names until published. Portal screens that read posts of deactivated accounts straight from the browser were not inventoried.
- Not covered by this change: other staff-only records (all orders, disputes, reports, role list) are still readable from any page once the code is unlocked; listed for a follow-up.
- Retried payment in the Owner's blocked-payments list: confirmed (one record per attempt). The list now shows the same decision for the same order once with "tried N times"; the permanent record is untouched. 3 tests.

## Sections 1–2 — organisation (implemented in this project)
- One shared set of list controls (search, sort, tabs, clear, result count; phone-safe) and one set of order list rules (12 tests).
- My Orders: search (item, order number, tracking), sort (newest, oldest, price), tabs All / Awaiting / Shipped / Delivered / Pickup / Cancelled / Refunded, choice kept in the page address, purchase date, compact cards that open for details and actions (an order needing payment or pickup steps opens by itself), pickup wording in the review form, sellers' incoming offers moved out (they are in Seller Hub). On screen as the Owner's account at 1280 and 390 wide: controls, empty search, clear, Cancelled tab (2 of 3), no sideways overflow. Not exercised: paying, a review submission, a pickup order.
- Seller Hub orders and listings: search (item, order number, buyer, tracking / item, SKU, category) and sort inside each tab. Not viewed on screen.
- Pickup-only: the live database already refuses new shipping orders for a pickup-only listing (trigger orders_enforce_listing_fulfillment, read today). Gap closed in the app: an order opened before the seller switched to pickup-only can no longer be paid as a shipped order. Not exercised with a real listing. Still open: accepted offers and auction wins have no pickup route.
- NOT done: PB Store, PB Bazaar price/status sort review, live shows, Vault, messages, notifications, payouts history, drafts, admin and Owner Finance lists; server-side paging for My Orders and Seller Hub (they filter the member's own loaded rows); desktop table view; label export beyond the existing batch printer.

## Section 3 — financial audit
- PB-001002 (Dec 16, $9.50 item) is in Team Testing; its payment, Stripe balance transaction and hold cannot be read from this project. This database has a different PB-001002 ($32.99, May 22, cancelled and refunded). No figure was reconstructed.
- This database: 9 orders (none paid and active), 0 company revenue lines, 0 Processing Reserve lines.
- Processing Reserve connection prepared as rules only (src/lib/processingReserveAllocation.ts, 6 tests, called by nothing): one collected line per payment (never per order), Stripe's actual deduction once per balance transaction, refunds capped at what was collected, test and real apart.
- Reserve screen and fee name control: built earlier; still not viewed on screen as the Owner.

## Section 4 — pricing audit (read-only, /tmp/audit-fees findings)
- Central schedule matches the approved rules (5%/8% around $500, no buyer platform fee, 3% / 14 days / $3,000, no Live payment counter).
- Fixed today: Live show note that still said processing applies to the "first 3 purchases".
- Found, not changed: the introductory promotion counts PAID sales (refunds give allowance back), not delivered sales, in the database and in the public terms; seller screens fall back to a flat 5% when an order has no stored commission; "Platform fee" is used as the label for seller commission in Sales & Wallet; "Card processing" is fixed text in emailed receipts, Smart Checkout server text and Local Pickup checkout/receipt; rates are repeated outside the schedule in about ten places; the schedule has a version label but no effective dates.

## Tracker
79 checks: 67 passed (84.8%) — unchanged. 18 systems: 9 verified (50.0%) — unchanged. The 68/79 figure given earlier today was wrong: there is no separate staff-code row.
Tests: 3,564 pass (was 3,549). Typecheck clean.
