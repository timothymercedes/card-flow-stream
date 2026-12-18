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
