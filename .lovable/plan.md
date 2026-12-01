# Live Sale Evidence, Buyer Visual Receipts, Admin Search and Video Retention

Status: plan only. Nothing has been built, no database or storage change has been made, nothing is published, Stripe stays in Test Mode and real seller sales stay locked.

## What I confirmed in the current app before writing this

- A still photo is taken from the seller's camera about 2 seconds before the timer ends, with a second attempt at the sale moment if none exists.
- That photo is saved on the livestream, not on the individual sale. The sale record copies it afterwards. The plan replaces this with a per-order link.
- Photos are stored in a publicly readable folder that any signed-in member can upload to.
- There is no video recording of sales today, and no sale-evidence record, retention log or deletion approval record.
- Orders already store their own price, shipping, tax, fee, commission, payout, refund and delivery figures.
- Disputes are linked to an order and record a status, a closing date and any card-network chargeback reference. Member reports can point at an order or a livestream.

## Clarification 1 — Video capture timing

How the clip is made
- While an auction round is running, the seller's device keeps recording the camera in short overlapping segments, so a complete playable recording of the last few seconds always exists. Nothing leaves the device during the round.
- The sale moment is the instant the server confirms the winner. The clip covers about 3 seconds before that instant and about 1.5 seconds after it, roughly 4.5 seconds in total.
- The 3 seconds before are the closing countdown, when the seller is showing the item. The 1.5 seconds after show the item at and just past the sale.
- The clip is tied to the order number the server returns for that winner, never to the livestream as a whole.

If the item is not in the camera frame
- The app cannot recognise what is in the picture. It records what the camera sees and does not judge it.
- Sellers accept a notice before going live that they must hold the item to the camera at the close of every sale, and see a "show the item now" prompt in the final seconds.
- A completely dark or frozen picture is detected and recorded as "camera blank", which staff see as a flag.
- A clip that was stored but does not show the item is still kept as-is. Staff can mark it "item not visible" on the audit screen; it is never replaced with another image.

If the buffer is interrupted (camera switch, reconnect, app in background, round shorter than 3 seconds)
- The clip is saved with whatever continuous footage exists, and its real length is recorded.
- Under 2 seconds counts as failed with the reason "buffer interrupted".
- Phones or browsers that cannot record are recorded as "not supported on this device".

If recording or upload fails
- Up to 3 upload retries while the seller stays on the page. The sale, payment and order are never blocked or delayed by video.
- After that the order shows "Video not captured" with the reason, to staff and to the buyer. The photo remains the evidence.

When video counts as successful
Only the server can mark it, and only after all of these pass:
1. The file exists in private storage and is a real video of at least 2 seconds.
2. The file sits under that exact order's name.
3. The order belongs to the seller who uploaded it and to that livestream.
4. The link is saved on that order and read back.
A seller's device cannot set the success mark itself.

## Clarification 2 — Five-day retention and historical cases

Rule
- The 5-day countdown starts at carrier-confirmed delivery or buyer-confirmed receipt. A seller's own scan never starts it.
- A video is deleted automatically only when the order has never had a case of any kind.
- "Case" means: a dispute, a chargeback, a member report against the order or its livestream, an insurance claim, a legal hold, or an administrator preservation request.

Active versus historical
- Active: the case exists and is not closed. The video is preserved; deletion cannot even be requested.
- Historical: the case exists and is closed (resolved, rejected, dismissed or closed). The video is still preserved. Closing a case never restarts a countdown and never makes the video deletable by itself.
- The check is "has any case ever existed for this order", so an old resolved report blocks automatic deletion exactly like an open one.

How approval is recorded
- An administrator opens the order's audit screen and chooses "Approve video deletion". The button exists only when every case is closed and no legal hold or preservation request is active.
- The approval is saved as a permanent entry: order number, who approved, their role at that moment, the written reason, the list of cases reviewed with their closing dates, and the time.
- The approver must be an administrator or the owner, verified on the server, and cannot be the buyer or seller of that order.
- Approvals cannot be edited or removed. A withdrawal is a new entry.

What the deletion job checks, every time, immediately before deleting
1. Delivery is confirmed and 5 full days have passed.
2. No case is open.
3. No legal hold or preservation request is active.
4. If the order has ever had a case: a valid approval exists, it has not been withdrawn, and it is newer than the most recent case activity. A case opened or reopened after the approval cancels it.
5. The approver still holds an administrator or owner role.
If any check fails or cannot be read, the video is kept.

What gets deleted
- Only the video file. The photo, order, receipt, amounts, tax, payout, buyer and seller records are untouched.
- A permanent log entry records the order, file name, deadline, which rule allowed it, the approval used, and the time.
- The order then shows "Video removed under retention policy" instead of a broken link.

## Clarification 3 — Admin financial breakdown

Confirmed: read-only display. No new financial calculation, and no change to any fee, commission, shipping, tax, refund or payout rule.

Where each amount comes from (all are values already saved on the order at the time of sale or payment)

| Shown on the audit screen | Source |
| :--- | :--- |
| Item price | Order's saved sale amount |
| Shipping paid by buyer | Order's saved shipping amount |
| Sales tax, rate, jurisdiction | Order's saved tax fields |
| Buyer processing fee | Order's saved buyer fee |
| Total charged to buyer | Order's saved final charged total |
| Commission rate and amount | Order's saved commission fields |
| Platform fee | Order's saved platform fee |
| Seller processing fee | Order's saved seller fee |
| Net payout to seller | Order's saved seller payout amount |
| Payout paid, date, hold and reason | Order's saved payout fields plus payout history entries |
| Refunded amount, tax refunded, date | Order's saved refund fields |
| Payment and charge references | Order's saved Stripe references |
| Label cost and shipping margin | Order's saved label fields, owner and administrators only |

Preventing discrepancies
- The screen never adds, subtracts or recalculates. Each figure is printed exactly as stored.
- A figure that was never stored shows "Not recorded", never an estimate.
- The earnings ledger entries for the order are listed beside the order figures, unchanged, so staff see both originals.
- The screen has no edit controls and its server read cannot write.
- A test loads sample orders and checks every displayed figure equals the stored one.
- Platform-wide revenue totals stay owner-only and are not part of this screen.

## Unchanged from the corrected plan

- Photo capture by voice phrase, F8 on desktop and a shutter button on phones, with automatic backup 2 seconds before close, each labelled by how it was taken, and "missing" flagged to staff.
- Green confirmation only after the photo is stored and linked.
- Buyer visual receipt on the Orders page, grouped per seller and livestream, with enlarge and an on-demand video link.
- Staff search by order number, buyer, seller, livestream, item title or payment reference.
- Storage cost estimates.

## Build order, once approved

1. Show you the exact database and storage changes, rollback and isolated test results; wait for your approval before applying.
2. Per-order evidence record and private video storage.
3. Seller notice, capture controls and reminders.
4. Video recording, upload and server verification.
5. Buyer visual receipt.
6. Staff search and read-only audit screen.
7. Retention job, preservation rules and deletion approval.
8. Tests for every rule above, on an isolated database and Stripe Test Mode.

## Technical details

- New, additive only: an evidence table keyed by order id (photo path, capture source, video path, duration, status, failure reason, verified time); an append-only deletion-approval table; an append-only retention log; a preservation-request table; a private storage bucket with paths `{stream_id}/{order_id}`. No existing column, policy or financial function is altered.
- Evidence rows are written only by an authenticated server function that re-derives seller and stream from the order, reads the stored object's size and type, then links it. Browsers get read access to their own orders through signed, short-lived video links.
- Rolling capture uses two staggered MediaRecorder instances restarted on an interval, so one always holds a self-contained file; WebM where available, MP4 on Safari.
- Case lookup at purge time: `disputes.order_id` (including `stripe_dispute_id`), `moderation_reports` with subject order or stream, `user_reports` with target order or stream, `insurance` claims for the order, preservation requests. Dispute "closed" uses the existing lifecycle values and `closed_at`.
- Delivery start: earliest of `carrier_delivered_at` and `buyer_received_at`.
- The purge runs as an hourly scheduled server route in batches, takes a database lease, and re-runs all checks inside one transaction per order before removing the object.
- Audit read selects existing `orders` columns (`amount`, `shipping_amount`, `tax_cents`, `tax_rate_bps`, `tax_jurisdiction`, `buyer_processing_fee_cents`, `final_charged_total_cents`, `commission_rate`, `commission_amount`, `platform_fee_cents`, `seller_processing_fee_cents`, `seller_payout_amount`, `payout_paid_amount_cents`, `payout_paid_at`, `payout_held`, `payout_hold_reason`, `refunded_amount`, `refunded_tax_cents`, `refunded_at`, `stripe_payment_intent_id`, `stripe_charge_id`, `label_cost_cents`, `shipping_margin_cents`) plus `payout_ledger_events` and `platform_revenue` rows for that order, behind the existing admin role check.
- The existing photo path (stream-level link, public folder) is left working for old orders; new sales use the per-order record.

## Optional ideas

- Also preserve videos when a report is filed against the seller's account rather than the order or livestream. Today's plan covers those through an administrator preservation request.
- Move existing sale photos out of the publicly readable folder.
