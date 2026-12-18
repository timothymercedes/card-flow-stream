# Seller payouts: 100% for every seller, 4 hours after delivery (Owner decision Dec 18 2026)

Status: prepared and rehearsed. NOT applied to the app's database, not published, no money moved.
Applying it needs the Owner's approval (it changes what sellers can withdraw).

## What changes
- `payout_tier_pct` returns 100 for any number of deliveries (was 10 / 30 / 70 / 95).
- `seller_release_pct` ceiling 95 becomes 100; a seller with no standing record gets 100 (was 10).
- `admin_reset_seller_trust` returns a seller to 100 / 0 (was 10 / 90); same Admin and staff-code checks.
- Existing sellers' stored share is recomputed with the unchanged standing step (`recalc_seller_trust`).
  Live today: 4 seller records, all at 10%.

## What does not change
The 4-hour wait after the carrier confirms delivery; holds (dispute, delivery problem, review, flag); freezes;
the reduced share for accounts with high refund, dispute or late-shipment rates (10% / 30%, decided by the
unchanged standing step); staff adjustments; refunded orders earning nothing; fees; who is paid and how.

## Files
- `apply.sql` the change. `rollback.sql` restores the three earlier steps byte for byte and recomputes shares;
  it keeps every record and takes back nothing already withdrawn.
- `original.sql` + `live-hashes.txt`: the six live steps involved, read from the live database Dec 18 2026 03:10 UTC.
- `setup.sql`, `before.sql`, `scenarios.sql`, `run.sh`: rehearsal on a throwaway database. `rehearsal-output.txt`: 35 checks pass.

## App side (already in this project, safe before and after)
The seller payout screens ask the server which rule the database runs (`full_release`) and word the explanation
accordingly, so they are correct whether or not this change has been applied.

## Order of release
1. Publish the app. 2. Apply `apply.sql`. 3. Read one seller's payout breakdown and confirm `release_pct` 100.
Sellers on automatic provider payouts are unaffected by this rule until payouts on request are in force.

## Part 2: payout protection under the 100% rule (Owner decision, Dec 18 2026 03:23 UTC)

`restrictions.sql`, applied after `apply.sql`. Not applied to the shared database.

- A reduction to 30% or 10% stays only while documented grounds exist (same thresholds as before; freezes, order holds, the 4-hour wait and provider restrictions unchanged).
- Not counted against the seller: refunds on packages the carrier lost or covered by a shipping insurance claim, disputes decided in the seller's favour, and any refund, dispute, late shipment or insurance claim an Owner or Admin records as outside the seller's control (`exclude_order_from_seller_risk`, personal staff code required, never on their own order).
- Each reduction is one permanent record in `seller_payout_restrictions` with its grounds and figures; the seller gets one notice per level with the share, the reason, the automatic return and the appeal.
- 100% returns by itself the next time the seller's standing is computed once the grounds are gone; the record is closed, never removed.
- Appeals use the existing Appeals page (`payout_reduction`). Approval by a different staff member ends the reduction and starts a 30-day review period (`lift_payout_restriction`, server only).
- Records cannot be edited or deleted by anyone, the server included.
- Switch off with `restrictions-recovery.sql`: restores the earlier standing step exactly and keeps every record. Run it before `rollback.sql` when undoing the whole package.

Rehearsal: `bash run.sh` — 105 checks (35 for part 1, 70 for part 2 and the combined undo).

## 30-day protection after an approved appeal (Owner approval, Dec 18 2026 03:53 UTC)
- Approved: 30 days in which the appealed reduction is not applied again.
- A documented review may end it early for a serious new incident: `review_payout_relief` (Owner or Admin, personal staff code, never their own account). The incident must have happened after the appeal was approved, be one of the listed kinds (fraud indicator, chargeback, dispute, refund, late shipping, other serious), and carry a written description of at least 20 characters; an order named must be the seller's.
- The review only ends the protection. The seller's current record then decides their share through the unchanged standing step, with the usual reduction record, notice and right to appeal. The seller is also told that the protection ended.
- One review per approved appeal; review records (`seller_payout_relief_reviews`) cannot be edited or deleted by anyone. The seller reads their own; Owner and Admins read all in Trust reviews.
- Switch-off (`restrictions-recovery.sql`) closes the review entry point and keeps every record.

Still unchanged and for the Owner to know: the automatic freeze above 25% refunds / 10% disputes / 5 claims counts every order, excluded ones included, and stays until staff lift it; a staff adjustment of one seller's share is unchanged.
