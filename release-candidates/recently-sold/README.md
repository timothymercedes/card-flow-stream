# Recently Sold public projection — isolated approval candidate (Dec 6 2026)

Nothing here is imported by the app, placed in a migration folder or applied to the shared database. The homepage
keeps showing "Verified completed sales are currently unavailable." Read-only check on Dec 6: the function does
not exist live, all 49 columns it reads exist live, and the live database has **0** delivered-and-paid orders, so
the section would be empty today even if approved.

`bash release-candidates/recently-sold/run.sh` builds a throwaway local PostgreSQL from the structure-only snapshot
of the live database (real columns, the 7 order row rules, real `is_user_suspended`; no live rows), applies
`projection.sql`, runs the checks, rolls back and destroys the database. Last run: **ALL 30 CHECKS PASSED**.

## What is returned (and nothing else)
`sale_ref` (opaque code, not an order id), `title`, `image_url` (https only), `sold_price_cents` (item price only),
`sold_at` (rounded to the hour), `division` (marketplace | pb_store | live | bazaar), `seller_name`,
`seller_image_url`, `purchasable` (always false). No link target is returned, so a result cannot be bought.

## Eligibility, from the real schema
Marketplace / PB Store / Live (shared `orders` table):
- completed: `status = 'delivered'` with a delivery time (carrier, seller or buyer confirmation);
- paid: `payment_status = 'paid'` and `paid_at` set;
- excluded: any refund amount, refund time or refunded tax; cancelled; unpaid; failed; giveaway; zero price;
  returned, lost or failed delivery; insurance claim; **any** dispute row (open or closed, including replacement
  orders); **any** cancellation request (even declined); any refund-recovery case; demo, private or draft
  listings; private or demo shows; demo or suspended sellers; orders with no listing and no show.
PB Bazaar (`bazaar_orders`): `status = 'delivered'`, `paid_at` set, active store, published product **and
environment 'live'**. The live table only permits 'sandbox' (test payments) today, so Bazaar contributes nothing.

## Corrections to the earlier outline
- There is no `closed_seller_favored` dispute state and no `disputed` / `payment_failed` order status; the earlier
  draft assumed them. The candidate uses the real values and excludes every disputed order regardless of outcome.
- Bazaar has no 'refunded' status; its spelling is `canceled`.

## Limits and owner decisions
- Payout holds are not used as a filter: they reflect new-seller screening, not whether a sale is valid.
- Excluding every declined cancellation request and every closed dispute is deliberately strict.
- 20,000 eligible sales answered in ~0.7 s locally with no new index. For production traffic the homepage should
  cache the result briefly; an index on the shared orders table would be a separate, reviewed change.
- The rehearsal cannot prove hosted grants or performance on hosted hardware.

## Approval needed to go further
1. Apply `projection.sql` (one new read-only function; no table or rule changes).
2. Wire the homepage section to it through an anonymous server read and publish.
