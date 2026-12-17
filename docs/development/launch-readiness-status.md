# Launch status — Critical draft

> Dec 17 2026 reconciliation: **67/79 checks (84.8%), 10/18 systems (55.6%)**. The table below is the Dec 12 draft state and is kept as history; the current per-system list is in `src/lib/launchReadiness.server.ts` (LAUNCH_SYSTEMS) and `docs/verification/launch-completion-2026-12-17.md`.

2026-12-12, 18:45 UTC. Main baseline compared: 63858f712d03ad021349164b023c4a4513488a9e. Work saved after 242427b7. Draft-only data and test-mode payment calls. Nothing accepted, published, activated or submitted.

## Update Dec 12 2026, 22:00 UTC (Stripe test setup)

79 rows: **61 passed (77.2%), 6 partially verified, 1 failed, 9 blocked, 2 not tested, 0 production-ready.** Before this
update: 60 passed (75.9%). The one row that moved is env-browser-key (blocked to passed: the Owner stored the test
browser key; it is the Owner account's key and the one the on-screen cart payments used). Original 18: still 7
draft-complete (38.9%), 0 production-ready. A chat summary sent at 21:45 UTC that showed "83%" and 12 complete was wrong.

Done: the test notice address checks two signing secrets and the source of each notice (webhook_sources.py 15; unit
suite 2,920; live_fail.py 17 and vip_credit.py 30 re-run). Package for a team copy built. Not done: no team copy exists
yet, so no notice has been delivered by Stripe itself and no genuine end-to-end payment has run outside the draft.

## Check-level totals

79 rows: **60 passed, 6 partially verified, 1 failed, 10 blocked, 2 not tested, 0 production-ready** (19:12 UTC). A passed row is one named check on the draft, not proof of a whole division and not proof for the published app. The failed row is the existing live automatic-payout conflict.

Changes since the 76-row report (53/10/1/10/2): disputes, PB Bazaar after-sale and staff time moved from partial to passed on new evidence; three rows added (Smart Checkout: partial; coupons/international: passed; address bridge: passed).

## Sprint of Dec 12, 18:40–19:12 UTC, measured against the fixed 76-row baseline (53 passed)

Baseline rows newly passed since that baseline: **p4-disputes, p3-bazaar-after, p6-staff-time, p3-cart, p4-vip-credit-payable** (5; baseline rows passed now 58 of 76). Three rows added after the baseline are counted separately (2 passed, 1 partial). Evidence: cart_sold_screen.py 6, market_shipping.py 8, cart_languages.py 8, address_realtime.py 4, staff_roles.py 8, support_screen.py 7, bazaar_cart.py 9, vip_credit.py 30 (genuine test bank payout), suite 2,899. Defect repaired: support staff could not read support requests (0230). Still partial in the baseline: p3-bazaar (live CJ quotes), p3-pickup-pay (identity simulated), p6-languages (server messages, staff screens), p6-live-video (no media), p6-email (authorized inbox).

## Fee rule (corrected)

Owner rule of Dec 8 2026, reconfirmed Dec 12: no buyer platform fee, **no first-three payment counter**, no 2% live fee. Live: a US credit card where permitted pays a processing line capped at 3% and at the processor's cost; otherwise the seller pays. Marketplace and Vault: seller pays. PB Hub and PB Bazaar: company pays. Pickup protection fee (2%, cap $10) unchanged. Weekly commission and VIP unchanged. Monthly ladder and Legacy Founders not built.

## New evidence this round

| Check | Result |
| --- | --- |
| Live Smart Checkout through the app, real test holds (live_smart.py) | 52 passed |
| Smart Checkout on screen: consent window, private Fix Payment window, running balance, host status (smart_screen.py) | 11 passed |
| Itemized show receipt adds up to the two captures ($10.49 + $6.21 = $16.70) | 1 passed |
| Disputes with 48-hour response and evidence periods (disputes.py) | 44 passed |
| VIP credit, including automatic take-back after a refund (vip_credit.py) | 28 passed |
| Coupons, insurance, international line (market_rules3.py) | 14 passed |
| PB Bazaar taxed order and staff fulfillment on screen (bazaar_screen.py) | 8 passed |
| Staff idle periods, explanations, corrections (staff_idle.py) | 13 passed |
| Address-protection bridge (address_bridge.py) + address privacy re-run | 6 + 18 passed |
| Re-runs after the changes: live failure 17, live offers 38 | passed |
| Whole unit suite | 2,899 passed, 9 skipped |

Smart Checkout limits, stated plainly: Stripe refused raising an existing hold for the Owner's account ("not eligible for the requested card features"), so each win is a separate hold; the raise path is written but unverified. No real video was streamed. Payment events were fetched from the provider and delivered to the draft locally; the provider cannot reach a draft.

## The original 18 requirements (fixed list)

"Draft-complete" means every part that can be tested in this draft passed; each still needs its release step.

| # | Requirement | Status | What remains |
| --- | --- | --- | --- |
| 1 | Seller approval | Draft-complete | Release and live smoke. |
| 2 | Stripe | Blocked | Test browser key installed for the app, provider-delivered notices for payment and payout events, Express controls. |
| 3 | Shippo | Partial | Test mode verified (13 carriers, label, void, scans). The published app's key mode must be read on /admin/shipping-health. |
| 4 | Registration and recovery | Partial | Password reset and deactivation pass. Google/Apple return and real delivery of sign-in emails need an authorized inbox and device. |
| 5 | Marketplace | Draft-complete | Listing, Buy Now, offers, counteroffers, auction, cancel/expiry, coupons, insurance, international, shipping scenarios, sold-item cart and refunds pass. Release, provider-delivered notices on the team copy. |
| 6 | Live auctions | Partial | Bids, concurrency, offers, direct charge and Smart Checkout pass in test mode. Remaining: real video/playback/reconnect; raising a hold (unsupported on this account); provider-delivered notices. |
| 7 | PB Store (PB Hub) | Draft-complete | Release and live smoke. |
| 8 | PB Bazaar | Partial | Taxed checkout, staff fulfillment on screen, refunds, no supplier order pass. Remaining: live CJ price/stock/shipping quotes in a cart (no CJ product in draft data). |
| 9 | PB Trade / Vault | Draft-complete | Release. |
| 10 | Local Pickup | Partial | Paid handover, refunds, commission pass (44). Identity and liveness checks were simulated; needs a tax registration to sell. |
| 11 | Seller payouts and reserves | Failed | Live accounts pay out automatically, which conflicts with the release rules; holding-period treatment; $9.50 correction. Draft rules pass (120 checks). |
| 12 | Refunds and disputes | Draft-complete | A chargeback won back at the bank cannot be produced in test mode. |
| 13 | Taxes and reconciliation | Blocked | No tax registrations exist; reconciliation itself passes. |
| 14 | Shipping and tracking | Partial | Labels, scans, delivery release, shortfalls pass. Remaining: signature/insurance parcel cases, real carrier key check. |
| 15 | Security and permissions | Partial | Data rules, staff pages, address privacy and bridge pass. Remaining: full scan after release on the app; two shared-settings warnings to confirm. |
| 16 | Performance and stability | Draft-complete | Real-traffic measurement only after release. |
| 17 | Website and mobile | Partial | Pages and phone layout pass. Signed iOS/Android builds and device checks not run (no paid build started). Languages partial. |
| 18 | Owner readiness center | Draft-complete | Shows these rows with the partial status; address-protection switch added. |

Seven of 18 draft-complete (1, 5, 7, 9, 12, 16, 18). The earlier "2 of 18" used a different category list (the 24-system audit grouping); this table uses the Owner's fixed list, and 12 is new this round.

## Internal work still unfinished (not Owner decisions)

Live CJ quotes in a Bazaar cart; sold-item update on an open cart on screen; remaining English-only checkout errors and staff screens; genuine test transfer for a VIP credit; real media; full Owner time dashboard with weeks of data.

## Owner actions, in dependency order

1. Legal: sales tax registrations, and confirmation that the credit-card processing line is allowed where it will be charged. Until then tax collection and the buyer processing line stay off.
2. Decide how long earnings may be held under the existing release rules (holding-period limits), without changing the 5% policy.
3. Review the release plan (docs/development/release-plan.md) and approve acceptance. Migrations 0200–0230. Buyer-address protection: accept, publish, then switch it on from Launch Readiness.
4. After acceptance, one team copy from current main with the Owner test account's keys; separate reachable notice addresses for platform and seller-account events, including payment_intent.succeeded, payment_intent.canceled and payment_intent.payment_failed.
5. Read /admin/shipping-health on the published app before any carrier-key change.
6. Stripe: manual payout schedule / Express controls for sellers; ask whether incremental authorization can be enabled; approve or reject the $9.50 correction.
7. Authorized inbox, Google/Apple and device checks; signed phone builds.
8. Security scan on the app after release, then separately approved live smoke and activation. Stripe branding is complete (Owner's own evidence).

Credits: balance 307.90 at 18:36 UTC (339.60 at the last report). No credits purchased. No real payment, payout, label, supplier order, member message or production change.
