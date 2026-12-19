# Smart Shipping and Seller Experience upgrade — verification report (Dec 19 2026)

Scope, verbatim: docs/development/smart-shipping-upgrade-2026-12-19.md and smart-shipping-upgrade-approval-2026-12-19.md.
Environment: saved project (preview). Nothing published. No database change applied. No payment, refund, payout, label or postage purchase. PB-001079 read only.

## Checks run
| Check | Result |
| --- | --- |
| Build | OK (01:12 UTC) |
| Typecheck | Passed |
| Automated tests | 3,787 passed, 6 failed, 9 skipped of 3,802. The 6 are the existing sign-up/recovery email checks, not from this work. 28 new tests cover these rules. |
| Database rehearsal (release-candidates/smart-shipping) | 34 of 34 on a private copy |
| Signed-in screen check, computer and 620-pixel phone | Seller Hub order of sections, phone seller menu, Shipping Center, PB-001079 stage and reprint button: passed. Read only. |

## Built
1. Envelope orders: choosing the envelope no longer marks anything shipped. Seller sees the explanation, prints or downloads an address sheet (before and after mailing), may switch to tracked, and must tick and confirm "I mailed this envelope".
2. Order stages for buyer and seller: Awaiting payment / Payment confirmed, Preparing shipment, Label created, Carrier accepted, In transit, Delivered, Completed; envelopes use Mailed by seller and Received. A label never reads as shipped.
3. Unpaid Live wins: 30-minute countdown from the end of the show in My Orders and in the payment window; expiry step built and switched OFF (UNPAID_WIN_EXPIRY_RELEASED).
4. Smart Shipping rules: five package presets with limits; envelope only for raw cards under $20 within letter weight; seller profiles with carrier rate, flat price, free shipping, additional-item price, free-over threshold and promotions, all seller-funded.
5. Shipping Center in Seller Hub; saving profiles waits for the database release.
6. One-tap package picker in the Live room (both layouts).
7. Smart Bundles in Seller Hub orders: same buyer, seller and address across Marketplace and several shows; never delays an order already due.
8. Seller Hub: Needs Your Attention first, then Quick Actions, Wallet, Sales Performance, Recent Activity, Growth, Store Performance; six-entry phone menu.
9. Owner Finance: shipping funds by order, with unassigned money shown apart.

## PB-001079 and other orders
- Marked shipped at 2026-12-19 00:13:58 UTC by the envelope shortcut. No label, no postage, no tracking.
- Buyer paid $0.80 shipping. It is not in the seller's $1.90 and has not been assigned.
- Its 14-day earnings release was scheduled by that step (release 2027-01-02). Not changed.
- No other paid order was affected: the only other "untracked" order is a cancelled one from May 2026.

## Not built or not proven
- Bundle shipping charges at checkout, profile pricing at checkout, product-level profile assignment, and shipping notices: rules are written and tested, not connected to payments.
- Live package prices come from the existing weight-based estimate, not a live carrier quote, because the destination is unknown before the win.
- The expiry step was tested with a stand-in for the payment provider, never against Stripe.
- Recording lines into the shipping ledger from checkout, labels and refunds.
- PB Store, PB Bazaar and PB Trade screens were not changed; the rules refuse Bazaar and Local Pickup.
- New seller wording is English only.
- No real phone, no second device, no real carrier quote or label.

## Waiting for the Owner
- Apply release-candidates/smart-shipping (profiles and shipping ledger).
- Switch on the 30-minute expiry.
- Postage provider decision (docs/development/untracked-postage-investigation-2026-12-19.md).
- What to do with PB-001079's $0.80 and its scheduled release.
