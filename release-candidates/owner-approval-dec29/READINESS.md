# Release readiness — Dec 29 2026

Evidence kinds: **rehearsal** = real database rules run on a throwaway local database; **unit** = mock tests;
**live read** = read-only check of the running site. Nothing here was verified with real postage, payments, payouts or push.

## Already resolved (verified)
- Sold items stay visible as Sold in Following Stores and the Community Feed; Live and Flex Live labeled apart (live since 0296; live read Dec 29).
- Item barcode / "checked it by hand" step: gone from seller shipping; no stage, action or lock depends on it (code audit + unit).
- EasyPost is the only provider that quotes or buys postage; Shippo remains only for historical label refunds and old tracking (code audit).
- Founder money controls stay off and refuse on the server while unreleased (code audit).
- Staff counts, View Now and queues use one rule for help requests and one for cases (code audit + unit).

## Implemented, not published (app code; unit-tested)
- Order help requests queue and count; overdue/refund-due queue (hidden until its database change is applied).
- Hourly shipping job: seller reminders use an accepted notice kind and are counted only when saved.
- Bid, outbid, show-reminder, live-start, share and collab-answer bell notices were refused by the database and never arrived; they now save under accepted kinds.
- A delivery first found by the tracking recovery pass now starts the 4-hour payout wait (it was marked delivered but never became payable).
- A verified package's label or envelope postage can no longer be voided by the seller (server refusal + button hidden).
- Seller "mark shipped", "mark resolved", host "mark resolved" and cart "remove" no longer report success when nothing was saved.
- Seller payout wording corrected to "4 hours after carrier delivery".

## Staged database changes awaiting approval (rehearsal)
See README.md in this folder: 1 order-save repair (shipping blocker), 2 twelve security rules, 3 staff order cases.

## Still open
- The label file link is still readable by the seller's browser after the lock (needs a database permission change; not prepared).
- No staff-authorized label reprint exists, though the lock message refers to one.
- Untracked envelopes become payable at once on buyer confirmation, without the 4-hour wait (Owner decision).
- "Print & Attach Label" can never show as complete: no print time is recorded anywhere, and stages must stay independently recorded, so it needs a small database addition (not prepared). "Packed" is likewise only filled in at the package scan.
- Local Pickup orders cancelled after payment are not staff cases (pickup rules apply).

## Not verified (physical / outside provider)
Real EasyPost label purchase and scan, carrier delivery notice timing, staff push delivery, native sign-in and screen-edge spacing on real devices.

## Release record — Dec 29 2026 (Owner-authorized)
- Applied live, each byte-identical to its rehearsed file after matching live fingerprints: 0297 order-save repair, 0298 twelve security rules, 0299 staff order cases.
- Live no-change check after 0297: a signed-in member's save against a non-existent order returns normally (it returned the recursion error before). No order row changed (14 before, 14 after; guard fingerprints unchanged).
- Earlier "reproduction failed" report reconciled: that rehearsal used a hand-simplified copy of the order read rule; the live rule (rewritten in 0232) is what loops. With the exact live rules the error reproduces (3 cases) and is gone after the repair (32 cases), and returns after the undo (3 cases).
- Sign-in alerts: routine low-risk new-device alerts can be reviewed together per account with a recorded note; new-country and impossible-travel alerts always stay open; Promotion review no longer lists sign-in alerts.
- Intro promotion: enrollment is not automatic (staff create and activate each one; none exist). For an active enrollment the first eligible paid sale starts 14 days, continues to the minimum sales count, capped at $3,000. Automatic enrollment is a fee decision awaiting the Owner.
