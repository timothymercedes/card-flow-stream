# PullBid Live — coordinated correction verification

Date: December 26, 2026, UTC. Environment: main-project local preview with the actual Owner session; preview shares Lovable Cloud with the published site. Base commit: c682b71a; this report accompanies the correction commit. Not a publication or a declaration of 18/18 launch readiness.

## Delivered correction scope

| Area | Status and evidence | Remaining scope |
| --- | --- | --- |
| Financial displays | Partially verified. Shared seller summaries and partial-refund spellings; payable and held balances are kept distinct; failed financial reads show unknown/retry. Shipping differences no longer invent seller debt. Focused rules and full suite passed. | Provider-level reconciliation of every division, historical adjustments and bank payout proof are not completed. Bazaar profit is not fully integrated into Owner Finance. No fee or payout policy changed. |
| Shipping | Verified in code/tests and existing label access in the preview. EasyPost alone supplies new platform quotes, purchases and address checks; historical Shippo records/refunds retained. Existing purchased shipment recovery is read-only. Pending refunds retain valid labels and locks; confirmed matching unused refunds release replacement eligibility. | No new postage bought, carrier refund requested, or real refund confirmation sent. External label registration and non-card envelope photo eligibility remain unreleased. |
| Orders | Shared seller work/pickup tab rules; exact-count numbered administrative order/shipment pages; processing/authorized payment cancellation blocked. Rules passed regression tests. | Every role's restricted administrative list was not exercised with a positive staff-code unlock. |
| Attention and organization | Shared role-scoped source counts, account/portal/category badges and top attention panel. Support count 1 displayed and View Now selected its exact section. Owner Bazaar aggregate requires the existing Owner projection to authorize first. Unknown security count shows a dash, never a false zero. | This is not universal instant synchronization yet: published notifications/support update live; other queues refresh on focus or every 30 seconds. Source publication/doorbells need separate privacy-reviewed approval. Unknown count availability was checked, not an exact numeric security total. |
| Desktop/phone/tablet | Owner attention before management search; Seller Hub attention above its sections; phone Owner subpage after counts load; tablet attention without page overflow; desktop account entry shows count availability. | Not a full visual audit of every website and native-app screen. |
| Categories and Live/Flex | Broad categories used in scheduling; existing Live/Flex, retail and trade guards preserved and covered by their regression suites. | No physical host/viewer broadcast, camera, group chat or live-end/payment race acceptance in this pass. Active-show-only payment release is not certified live. |
| Security and staff time | Bounded histories cannot be marked fully reviewed; show more accounts control and accurate aggregate serious-event count; unknown timesheet reads explicit and test accounts excluded. Tests passed. | Complete full-history security aggregation/account-event paging and positive restricted staff-code checks remain. Evidence was not deleted or automatically dismissed. |

## Checks

- PASS: newest source build entry, 10:33:19 UTC, build OK.
- PASS: final full suite started 10:33:36 UTC, 531 files / 4,651 tests passed, 0 failed. Nine isolated-only Marketplace Stripe-accounting tests skipped because they intentionally run only through `scripts/verify-marketplace-accounting.sh` with a disposable database. They are not payment passes.
- PASS: desktop 1280×1800, phone 390×844 and tablet 768×1024, actual Owner preview, no browser console/page errors in the final script.
- PASS: `/admin` attention is above management search; Support View Now selects `/admin?tab=support&attention=open`. Staff-code protection remains; ticket content behind it was not verified.
- PASS: delivered PB-001083 still offers Download label; downloaded bytes are a genuine PDF. Package Scan is correctly unavailable after delivery. No duplicate postage purchase occurred.
- PASS: phone Owner Bazaar subpage retains top attention after counts load; tablet attention has no page overflow; desktop account menu has the Owner Portal count indicator.
- PASS: new refund completion tests cover matching unused tracked labels, scanned labels, newer replacements, envelope SUCCESS/replay, and failed history writes preserving the lock.
- PASS: Owner Bazaar aggregate tests refuse unauthorized access before private reads, use the exact count rather than a capped exception list, and preserve unknown on a failed read.
- REVIEW: independent reviewer reported one high finding: pending carrier refund confirmation lacked replacement-postage completion. It was fixed in both provider confirmation and retained historical reconciliation paths and regression-tested. No second independent review was requested or claimed.

## Genuine release and verification dependencies

1. Privacy-reviewed database aggregation/doorbell changes for exact full-history security totals and immediate updates for every queue. No shared schema/RLS change made by this correction.
2. Authoritative payment/postage evidence and separate approval before correcting historical money, balances or payout records. No production adjustment or fund movement made.
3. Owner-authorized unlocked staff sessions for positive restricted queue checks; two physical devices and a controlled provider environment for camera/chat/broadcast and payment-race acceptance.
4. Reviewed server eligibility/provider changes before enabling non-card envelope photo scanning or registering labels bought outside the app with EasyPost.
5. PB Bazaar automation: the earlier request saved $150/order, $2,000/rolling 24h, 5% AND $2 increase and 10% AND $1 net profit; all adjustable, emergency pause present. Automatic purchasing/paying still off pending sufficient verified supplier funds, publication and scheduled activation. Shopify ordering/payment access remains unavailable.

## Costs and safety

- No postage purchase, customer charge, supplier purchase/payment, refund request, balance movement, historical-record adjustment, schema change or publication during this correction request.
- Credits tool recorded 35.70 credits so far for the correction request, including 0.25 covered by daily free allowance; this is a running measurement, not its final bill. It excludes Cloud/app runtime costs. Earlier supplier-limit request separately recorded 16.80 credits.
- Original owner directive retained verbatim in `docs/development/platform-wide-correction-2026-12-26.md`. The roadmap/checklist keep the unfinished scope open rather than certifying the entire platform.
