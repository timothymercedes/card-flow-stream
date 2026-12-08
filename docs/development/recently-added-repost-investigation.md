# Marketplace — Recently Added: cancel-and-repost investigation (Dec 8 2026, 22:55 UTC)

Owner requirement: sellers must not gain homepage placement by repeatedly cancelling and reposting an
identical product; legitimate restocks and genuinely new listings must not be penalised.

## What exists today
- Recently Added orders by the listing's creation date. Editing a listing never changes that date, so
  editing cannot move a listing up (tested).
- A repost creates a NEW listing with a new creation date, so it does appear as newly added.
- Cancelled listings cannot be read by shoppers (the live read rule shows only public, unexpired,
  not-cancelled listings; confirmed by reading the rule). The page therefore cannot see a seller's
  cancelled history, and it must not be given staff access to do so.

## Built now (Preview, no database change)
- `originalPublication` rule: a listing repeating a product (same seller, same title, same first photo)
  that the seller cancelled UNSOLD within 30 days keeps the earlier date. A listing whose earlier copy
  SOLD (restock), a different title or photo, another seller, or an older cancellation counts as new. Tested.
- `dropActiveDuplicates`: identical listings from one seller that are on sale at the same time show once
  on Home, at the earliest date. Applied to the Recently Added row.

## Not possible without a database step (not prepared, not applied)
The rule above needs the seller's cancelled history. Proposed candidate for the approval package:
1. A stored "first published" date on each listing, set by the database when a listing is created: copied
   from the seller's most recent unsold cancelled listing of the same product within 30 days, otherwise now.
2. The public Recently Added read orders by that date.
3. Rehearsal must prove: edit does not move a listing; cancel-and-repost keeps the old date; restock after a
   sale is new; different product is new; no seller, order or money record changes.
Open question for the owner when the candidate is presented: the look-back period (30 days proposed) and
whether a changed photo alone should count as a new product.
