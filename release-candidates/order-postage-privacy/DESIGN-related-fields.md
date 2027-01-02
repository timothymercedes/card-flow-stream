# Private order economics — design and checklist (Jan 2 2027)

Extends the postage privacy package to every related private field. Facts below were read from the live database
and current main on Jan 2 2027 (read-only). Nothing here is applied.

## Why one column permission is not enough
The database gives one read permission per column to all signed-in browsers; it cannot tell the buyer of an order
from its seller. So a figure the seller may see but the buyer may not has to be closed to every browser and handed
to the entitled people through a checked step (`order_seller_figures`, the same pattern as `order_addresses`).

## Inventory
| Where | Fields | Who can read today | Target | Stage |
|---|---|---|---|---|
| orders | label_cost_cents, shipping_margin_cents | buyer, seller, staff browsers | server and Owner accounting only | 1 (ready, rehearsed 39 checks) |
| orders | commission_rate, commission_amount, seller_payout_amount, seller_processing_fee_cents, fee_absorbed_by | buyer, seller, staff | seller of the order + unlocked Owner/Admin | 2 |
| orders | payout_held, payout_hold_reason, payout_eligible_at, payout_paid_at, payout_paid_amount_cents, seller_stripe_account_id | buyer, seller, staff | same | 2 |
| orders | label_url, label_transaction_id, label_refund_status, label_refund_requested_at (label file carries both addresses) | buyer, seller, staff | same | 2 |
| orders | shipping_settings_snapshot (seller's saved shipping settings) | buyer, seller, staff | same | 2 |
| orders live updates | all of the above ride in the update message | follows column permission | closes with stages 1 and 2c | 1, 2c |
| live_checkout_items | commission_cents, seller_processing_cents | the buyer of the checkout | not the buyer | 3 |
| stream_tips | platform_fee, streamer_payout | tipper and streamer | tipper sees only what they paid | 3 |
| trades | from_/to_ label_url, label_transaction_id | both traders (each sees the other's label) | each trader only their own label | 3 |
| disputes | payout_held, original_payout_id | buyer, seller, reporter | seller and staff | 3 |
| order_returns | label_shipment_id (provider reference) | buyer, seller | staff/server; buyer keeps label_url and the postage withheld from their refund | 3 |

Checked and already correct (no change): seller_postage_charges, seller_commission_allocations,
seller_weekly_vip_reviews, payout_executions, stripe_accounts (seller's own + staff); shipment_address_records
(sender + staff); platform_payouts, seller_payout_control (Owner); Bazaar supplier costs and margins (Bazaar
admins); promotion_order_usage (no read rule, no rows for browsers). Buyers keep: amount, shipping_amount, tax,
their own processing/platform fee, refund totals, payment references, carrier, tracking number and link.
Buyer responses already reviewed in Step 1: the delivery-choice response no longer carries postage.

## Stages and whether they can be split
Each stage stands alone; a later one never requires undoing an earlier one.
1. `schema.sql` — label cost and shipping margin. Screens already published (bd287551). **Ready for approval now.**
2a. `stage2a-seller-figures-function.sql` — adds the checked read step. Additive, changes no permission; can be
    applied any time. Draft, rehearsal to be added to run.sh.
2b. Code (no approval): SellerHub, SellerEarningsHub, SellerShippingQueue, SellerActionCenter,
    SellerUniversalSearch, UnifiedFinancialCenter, admin, admin finance, sale evidence, disputes queue, shipments
    panel and revenue admin read these figures through the step; buyer screens already stopped listing them
    (ORDER_BUYER_COLUMNS, this commit). Publish.
2c. `stage2c-close-seller-figures.sql` — closes the columns and updates the Owner's switch. Only after 2a and 2b
    are live, otherwise seller and staff order screens stop loading. Needs its own approval. Undo: `stage2-rollback.sql`.
3. Other records, one small change per record, each independent; SQL written after each record's screens are read.

## Checklist for every stage
- [ ] buyer, seller, unrelated member, Owner/Admin (code locked and unlocked), signed-out: direct read, filter, sort,
      sum, update-returning, nested read, live update message, export
- [ ] Owner's address-protection switch on and off
- [ ] seller and staff screens still show their figures; Owner Finance totals unchanged
- [ ] stored values and ledger fingerprint identical before and after; undo proven
- [ ] live functions compared by hash before applying; published version confirmed before a closing stage
