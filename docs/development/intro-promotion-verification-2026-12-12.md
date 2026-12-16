# Seller launch promotion: implementation check against the Owner's confirmed terms (Dec 12 2026)

Read-only verification plus a rehearsal of the real commission rule in the draft's own data
(scripts/e2e-draft/promo_commission_rehearsal.py). No financial logic was changed. The live database has
no promotion enrollment of any status.

## Confirmed terms
3% commission for eligible new sellers for 14 calendar days from approved promotional enrollment (not
member signup) or the first $3,000 of eligible merchandise sales, whichever comes first. Only the part up
to the cap gets 3%; normal commission resumes afterwards; processing fees unchanged; once per verified seller.

## Matches (rehearsed)
| Rule | Result |
| --- | --- |
| 3% inside the allowance | $100 sale: $3.00 instead of $5.00 |
| Same order retried | still $3.00, allowance counted once |
| Sale crossing the cap ($500 sale, $200 left, standard 8%) | $6.00 on the $200 + $24.00 on the $300 = $30.00; enrollment becomes completed |
| After the cap | standard commission |
| After day 14 (5 seconds late) | standard commission |
| Enrolled but not yet approved/activated; revoked | standard commission |
| Clock start | staff activation sets start and end (start + 14 x 24 hours); signup never starts it |
| Merchandise only | sale amount excludes shipping; tax and processing are not touched |
| Staff-only enrollment and activation | Owner/administrator checked on the server; every step written to an append-only history |

## Differences needing an Owner decision (nothing changed)
1. **RESOLVED IN THE DRAFT (Dec 12 2026, Owner request): migration 0200_promotion_once_per_seller.sql; 33 checks in scripts/e2e-draft/promo_once_per_seller.py; reaches the app only when the draft is accepted; undo with release-candidates/promo-once-per-seller/rollback.sql.** Original finding: Once per verified seller is not enforced by the database. The duplicate check runs only in the staff
   enrollment step. The database accepted a second enrollment for the same seller with the same phone key,
   and the next sale after the first $3,000 was charged 3% again. Reachable by two staff enrolling at once
   or any direct record change. Fix: a database uniqueness rule (migration, approval needed).
2. **"Verified" means a verified phone number or a connected payout account**, not completed identity
   verification or approved-seller status, and "new seller" is not checked at all (a seller with past sales
   can be enrolled). Staff judgment is the only gate.
3. **Linked accounts are never recorded.** The field that would let one allowance cover a person's other
   accounts is never filled, so the once-per-person rule depends on the phone, email and payout match at
   enrollment time only.
4. **Allowance is used when checkout opens, not when payment succeeds.** An unpaid order the buyer removes
   from the cart (deleted) keeps its share of the $3,000 used; allowance returns only when an order is
   marked cancelled, expired, failed or refunded. This can only short-change the seller.
5. **The 14-day test uses the moment commission is calculated (checkout opening)**, so a checkout opened on
   day 14 and paid on day 15 still gets 3%.
6. **Auction and offer charges, Marketplace checkout and Local Pickup all pass through the same rule**;
   PB Hub and PB Bazaar are excluded. Confirm that is the intended scope of "eligible merchandise sales".
7. **Sales during the promotion still count toward the weekly $500 tier**, so the first normal sale after the
   promotion can already be at 8%.
8. **Not rehearsed:** allowance returned on refund (needs a real order; the draft has none). The code returns
   the whole promotional part on any refund stamp.

## Items 2-8 corrected in the draft (Dec 12 2026, Owner instruction)
Migrations 0201-0203; rehearsal scripts/e2e-draft/promo_settlement.py (66 checks) and promo_once_per_seller.py (30 checks);
undo release-candidates/promo-eligibility-settlement/rollback.sql. Offer still off; nothing applied to the app.

| Item | Now |
| --- | --- |
| 2 Eligibility | Starting needs approved seller, verified identity, payout account with charges and payouts enabled, and no earlier successful sale on the account or its linked accounts. Checked by the database at activation; staff screen shows the reasons. |
| 3 Linked accounts | A staff-confirmed duplicate is added to the same promotion (one shared allowance); enrollment and activation add linked accounts and newly verified identity keys (hashes only, never removed); a second unstarted promotion for the same person is withdrawn; all in the append-only history. |
| 4 Allowance | Checkout holds; payment uses. Failed, expired, cancelled, deleted or 30-minute-unpaid checkouts release the hold. Used + held can never exceed $3,000. |
| 5 14 days | Decided by the payment time. Paid after day 14 (or after revocation): standard commission, order commission and seller amount corrected in the same step, recorded in history. |
| 6 Scope | Marketplace (accepted Vault offers included, Owner answer), Live Auction, Local Pickup. PB Hub, PB Bazaar excluded; PB Trade creates no commission order; shipping excluded by the merchandise amount; tax and tips are never in the base. Purchases by the seller or a linked account get nothing. |
| 7 Weekly tier | Promotional sales still count toward the weekly total; the promotional part is always exactly 3%; one commission record per order. |
| 8 Refunds | Full refund returns the whole promotional amount; a partial refund returns the same share; repeated refund notices return nothing more. |

Remaining limits: real Vault offer order not exercised; no real Stripe payment, refund or duplicate webhook (order status changes were made directly); commission corrected at payment is not yet proven against the amount Stripe split at checkout for legacy destination charges; rollback not rehearsed; the staff screen was not opened in a browser; new translations unreviewed.
