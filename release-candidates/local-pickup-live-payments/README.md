# Local Pickup real payments and real ID checks — candidate

**Status: schema.sql APPLIED LIVE Dec 25 2026 (migration 0284, owner-approved, live hashes rechecked first). Both switches off, programme off, not published.** Owner direction Dec 24-25 2026 (real payments on the public
site; "Prepare with paid ID checks"; sellers paid "Same as Marketplace").

## What applying schema.sql does
Nothing a member can see or pay. Both new switches start off and the Local Pickup programme itself stays off.
- `pickup_payment_release` (+ permanent history): two Owner switches, real pickup payments and real (billed) ID checks,
  and the number of failed ID checks a member may run in 30 days (default 3, an assumption for the Owner to confirm).
- `owner_pickup_payment_release()`, `owner_set_pickup_release(what, on, note)`, `owner_set_pickup_id_check_limit(n, note)`:
  Owner only, personal staff code unlocked (checked in the database), note of 10+ characters.
- `pickup_identity_checks` and the server-only steps start / attach / finish. A pass sets the member's ID approval
  (`profiles.id_status`) and records provider, reference and document expiry through the existing `pickup_identity_verified`.
  PullBid Live never stores the document, its number or the selfie.
- Replaces `pickup_checkout_open` and `pickup_checkout_paid` (first lines only, plus the pickup place's state on the order
  so the sale counts in the Tax Center): a real payment only on this database while the switch is on; a test payment only
  on the separate testing database, exactly as today.
- Guard trigger on `pickup_checkouts` for every caller: test/real never changes; no real row while closed.
- A payment or ID check already under way when a switch closes is still accepted and recorded.

## Rehearsal (Dec 25 2026): `bash run.sh` = ALL 120 CHECKS PASSED (rehearsal-output.txt)
Throwaway local database; base = the Local Pickup rehearsal base with the six live steps this touches or relies on
proven byte-for-byte by hash (live-hashes.txt, read from the live database Dec 25 2026). Proves: nothing else changes;
who can read and change what; ID check rules (continue instead of paying twice, limit, expired document, repeat notices,
staff-required re-check); real payment from price to settlement; wrong amount refused; switch-off; testing database
stays test-only; recovery keeps every record; rollback refuses once real records exist.

## App side (in the preview code, inert until the database change is applied)
- pickupRelease.ts / pickupRelease.server.ts: the address decides the payment account; real starts need the switch.
- pickupCheckout.server.ts: a real payment is a Marketplace-style charge (seller earnings to the seller's own verified
  payment account, PullBid Live keeps commission, protection fee, card processing and tax). Refunds on a real payment
  take the seller's share back first, then refund the buyer; if the take-back fails nothing is refunded or recorded.
- pickupIdentity.server.ts + PickupIdCheck card (Local Pickup page and pickup checkout, seven languages): Stripe Identity
  document + matching live selfie on Stripe's own page.
- Owner card "Real payments and ID checks" in Pickup Finance → Pickup Sales and Tax.
- The every-minute pickup job also recovers missed real payments and ID check results on the published site.

## Costs (not incurred; nothing was started)
Stripe Identity's published U.S. price read Dec 25 2026: $1.50 per finished document + selfie check, first 50 free.
Not verified: whether Identity is enabled on the Owner's live Stripe account.

## Approvals needed, one at a time
1. DONE Dec 25 2026: schema.sql applied (opens nothing).
2. Publish.
3. Stripe: confirm Identity is enabled on the live account; optionally add `identity.verification_session.*` notices
   (not required: results are read when the member returns and by the every-minute job).
4. Open real ID checks (each finished check is billed).
5. Switch the Local Pickup programme on (existing Owner setting) and open real payments; then one small real pickup,
   handover and refund by the Owner as proof.

## Not proven / not built
- No real card payment, seller transfer, refund take-back or real ID check has been run; they can only be proven live.
- Test-mode end-to-end of the new seller-payment path was not run (the separate test backend was not used this turn).
- A failed take-back stops the refund for Owner review; it does not yet post a seller debt automatically.
- Wallet credit on a real pickup is limited to the buyer's fee and tax so the card covers the seller's earnings.
- Pickup sales tax collected shows in Pickup Sales and Tax; the Tax Center counts the sale and state but not the tax amount.
- Members approved by staff before this change count as verified without a provider check (existing rule, unchanged).

## Undo
Production: recovery.sql (closes both, keeps every record, paid pickups still finish; recovery-undo.sql restores the
Owner control). rollback.sql is rehearsal-only and refuses once a real pickup payment or ID check exists.
