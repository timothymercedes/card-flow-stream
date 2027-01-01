# Operational repairs — database package (Jan 1 2027)

**Status: PREPARED AND REHEARSED. NOT applied to the app's database.** Applying needs the Owner's approval of
`schema.sql` exactly as written (one migration, three parts). The app code published with it works before and after.

## What `schema.sql` changes (110 lines; nothing else)
| Part | Defect | Change | Records touched |
|---|---|---|---|
| 1 | The timed release (and buyer cancel) of an accepted offer was refused as "already paid" when the same buyer had bought another unit of the listing earlier | `release_accepted_offer` looks only at the buyer's orders made since the offer was sent (two added conditions; everything else byte-identical to the live step) | none |
| 2 | Every new order carried a 5% fee rate that belongs to no current rule | Column default becomes the Standard 8%; a new step stamps a NEW order with the seller's recorded rate (tier, or a lower personal agreement). The fee charged is still decided at payment by the existing steps. A fault in the stamp can never stop an order | none (existing orders keep their rate, amounts and payouts) |
| 3 | A label could, in one narrow moment, be bought for the address as it was before a buyer's correction | New counter `orders.ship_address_revision` (+1 on any delivery-address change, by trigger, not settable by hand). The app's postage claim succeeds only while the counter equals the one the quote was priced for | new column, value 0 on every existing order |

Not in `schema.sql`, never for the app's database: `isolated-only/test-withdrawal-eligibility.sql`. It lets a sealed
test copy request a withdrawal for a fully enabled TEST payout account so the withdrawal steps can run against the
mock provider. It refuses to install where a real enabled payout account or a live payout record exists, and stops
counting test accounts the moment a real one appears. The app's own eligibility rule is not changed by anything here.

## Undo
`rollback.sql`: restores the release step byte for byte (checked by hash), removes the two triggers and their
functions, returns the default to 0.05. It deletes no record; the counter column and stamped rates stay.

## Evidence: `bash run.sh` = ALL 53 CHECKS PASSED (rehearsal-output.txt)
Throwaway local PostgreSQL built from the structure snapshot and the verified offer harness; the shared database is
never contacted. The three live steps involved were first proven identical to the live ones by hash
(`live-hashes.txt`, read Jan 1 2027; `live-functions.sql` is the read-only copy).
- Defect reproduced before the change (already_paid), repaired after; a paid or started payment still blocks a release;
  only the buyer can cancel; earlier purchases untouched; the 3-hour wait still enforced.
- Fee rate: Standard for an unrated seller, recorded tier, lower agreement, revoked/higher agreement ignored, supplied
  rate replaced, charged fee left alone, no restamp on edit, fault swallowed, members cannot call the steps.
- Address counter: the Owner's own correction shape (state written out to NY, ZIP+4, apartment in the street); stale
  claim refused, current claim accepted, correction refused after a claim; two real simultaneous sessions both ways.
- Applying twice is safe; applying rewrote no existing order (row fingerprint); undo and re-apply proven.

What this does not prove: the screens and the carrier/payment providers. Those belong to the sealed signed-in run.
